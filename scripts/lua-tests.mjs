import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformJsx } from "../builder/jsx-lists.mjs";
import { transformModuleDeclarations } from "../builder/module-declarations.mjs";
import { transformSecureSnippets } from "../builder/secure-snippet.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const tests = join(root, "tests/lua");
const configPath = join(root, "tsconfig.json");
const python = ["-I", "-X", "utf8", "-c"];
const pythonSetup = [
    "import pathlib, sys",
    "if sys.argv[1]:",
    "    sys.path.insert(0, sys.argv[1])",
    "from lupa.lua51 import LuaRuntime",
].join("\n");
const pythonRun = pythonSetup + `
run = LuaRuntime().eval("""
    function(source)
        local chunk, syntax = loadstring(source, "@lua-fixture")
        if not chunk then error(syntax, 0) end
        local ok, failure = xpcall(chunk, function(value) return debug.traceback(tostring(value), 2) end)
        if not ok then error(failure, 0) end
    end
""")
run(pathlib.Path(sys.argv[2]).read_text(encoding="utf-8"))`;
const luaVersion = 'assert(_VERSION == "Lua 5.1")';

function findInterpreter(pylibs) {
    if (spawnSync("python", [...python, pythonSetup, pylibs], { stdio: "ignore", windowsHide: true }).status === 0) {
        return { executable: "python", args: [...python, pythonRun, pylibs] };
    }
    for (const executable of ["lua5.1", "luajit"]) {
        if (spawnSync(executable, ["-e", luaVersion], { stdio: "ignore", windowsHide: true }).status === 0) {
            return { executable, args: [] };
        }
    }
}

const isTypeScript = path => /\.tsx?$/.test(path);

async function selectTests(selection, cwd) {
    if (selection.length && (selection.length > 1 || isTypeScript(selection[0]))) {
        return selection.map(path => resolve(cwd, path));
    }
    const prefix = selection[0];
    const files = (await readdir(tests, { withFileTypes: true }))
        .filter(entry => entry.isFile() && isTypeScript(entry.name) && (!prefix || entry.name.startsWith(prefix)))
        .map(entry => join(tests, entry.name))
        .sort();
    if (!prefix) files.push(join(root, "tests/keyed-map-runtime.ts"), join(root, "tests/scheduler-runtime.ts"));
    return files;
}

export async function runLuaTests(args, {
    cwd = process.cwd(),
    dependencySource = import.meta.url,
    pylibs = process.env.KUMI_PYLIBS ?? "",
} = {}) {
    const invalid = args.find(arg => arg.startsWith("-") && arg !== "--require-lua");
    if (invalid) {
        console.error(`Unknown option ${invalid}. Run npm run test:lua -- [--require-lua] [files...]`);
        return 1;
    }

    const interpreter = findInterpreter(pylibs);
    if (!interpreter) {
        if (args.includes("--require-lua")) {
            console.error("Lua 5.1 is required. Use Python with lupa.lua51, lua5.1, or luajit.");
            return 1;
        }
        console.log("SKIP (no Lua 5.1)");
        return 0;
    }

    const files = await selectTests(args.filter(arg => arg !== "--require-lua"), cwd);
    if (files.length === 0) {
        console.error("No Lua tests match the selection.");
        return 1;
    }

    const load = createRequire(dependencySource);
    const ts = load("typescript");
    const { Transpiler } = load("typescript-to-lua");
    const diagnosticsHost = { getCurrentDirectory: () => root, getCanonicalFileName: name => name, getNewLine: () => "\n" };
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    if (config.error) {
        console.error(ts.formatDiagnostics([config.error], diagnosticsHost));
        return 1;
    }
    const converted = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, root, configPath);
    if (converted.errors.length) {
        console.error(ts.formatDiagnostics(converted.errors, diagnosticsHost));
        return 1;
    }

    let failed = 0;
    for (const file of files) {
        const name = relative(cwd, file).split(sep).join("/");
        const directory = await mkdtemp(join(tmpdir(), "kumi-lua-"));
        try {
            const bundle = join(directory, "test.lua");
            const options = {
                ...converted.options,
                configFilePath: configPath,
                pathsBasePath: root,
                rootDir: root,
                noEmit: false,
                luaTarget: "5.1",
                luaLibImport: "require",
                noImplicitSelf: true,
                luaBundle: bundle,
                luaBundleEntry: file,
            };
            const host = ts.createCompilerHost(options);
            const roots = file.endsWith(".tsx") ? [file, join(root, "src/jsx.d.ts")] : [file];
            const original = ts.createProgram(roots, options, host);
            const lowered = new Map();
            for (const { fileName, isDeclarationFile, text } of original.getSourceFiles()) {
                if (isDeclarationFile) continue;
                const secure = transformSecureSnippets(ts, fileName, text, { program: original }) ?? text;
                const module = transformModuleDeclarations(ts, fileName, secure, { program: original, rejectUnknown: true }) ?? secure;
                const source = transformJsx(ts, fileName, module) ?? module;
                if (source !== text) lowered.set(host.getCanonicalFileName(resolve(fileName)), source);
            }
            let program = original;
            if (lowered.size > 0) {
                const compilerHost = ts.createCompilerHost(options);
                const read = compilerHost.readFile;
                compilerHost.readFile = path => lowered.get(compilerHost.getCanonicalFileName(resolve(path))) ?? read(path);
                program = ts.createProgram(roots, options, compilerHost);
            }
            const diagnostics = ts.getPreEmitDiagnostics(program);
            const { diagnostics: luaDiagnostics } = new Transpiler().emit({ program });
            const all = [...diagnostics, ...luaDiagnostics];
            if (all.length) {
                throw new Error(ts.formatDiagnostics(all, diagnosticsHost));
            }

            const result = spawnSync(interpreter.executable, [...interpreter.args, bundle], { encoding: "utf8", windowsHide: true });
            if (result.error) throw result.error;
            console.log(`${name}: ${result.stdout.trim() || (result.status === 0 ? "ok" : `failed (${result.signal ?? result.status})`)}`);
            if (result.stderr) process.stderr.write(result.stderr);
            if (result.status !== 0) failed++;
        } catch (error) {
            failed++;
            console.error(`${name}: ${error.message}`);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    }
    console.log(`lua-tests: ${files.length} ${files.length === 1 ? "file" : "files"}, ${failed} failed`);
    return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    process.exitCode = await runLuaTests(process.argv.slice(2));
}
