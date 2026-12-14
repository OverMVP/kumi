// Compile each Lua fixture with Kumi's native compiler and run it in Lua 5.1.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const workspace = join(root, "tests");
const fixtures = join(workspace, "lua");
const output = join(root, "build", "native-tests");
const toolchain = join(root, "build", "toolchain");
const packer = join(toolchain, "debug", process.platform === "win32" ? "kumi-pack.exe" : "kumi-pack");
const usage = "npm run test:lua -- [--require-lua] [--workspace dir] [prefix | files...]";

// The fixture receives the same varargs as an addon file: its name and private table.
const runnerSource = `
local path = ...
local file = assert(io.open(path, "rb"))
local source = file:read("*a")
file:close()
local chunk, syntax = loadstring(source, "@" .. path)
if not chunk then error(syntax, 0) end
local ok, failure = xpcall(function() return chunk("KumiTest", {}) end, function(value) return debug.traceback(tostring(value), 2) end)
if not ok then error(failure, 0) end
`;
const pythonRunner = (pylibs) => [
    "import pathlib, sys",
    `sys.path.insert(0, ${JSON.stringify(pylibs)})`,
    "from lupa.lua51 import LuaRuntime",
    "lua = LuaRuntime()",
    "assert lua.eval('_VERSION') == 'Lua 5.1'",
    "run = lua.eval('''function(source, name)",
    "  local chunk, syntax = loadstring(source, '@' .. name)",
    "  if not chunk then error(syntax, 0) end",
    "  local ok, failure = xpcall(function() return chunk('KumiTest', {}) end, function(value) return debug.traceback(tostring(value), 2) end)",
    "  if not ok then error(failure, 0) end",
    "end''')",
    "path = pathlib.Path(sys.argv[1])",
    "run(path.read_text(encoding='utf-8'), path.name)",
].join("\n");

function findInterpreter(pylibs) {
    const probe = ["-I", "-X", "utf8", "-c", `import sys; sys.path.insert(0, ${JSON.stringify(pylibs)}); from lupa.lua51 import LuaRuntime`];
    if (spawnSync("python", probe, { stdio: "ignore", windowsHide: true }).status === 0) {
        return bundle => ["python", ["-I", "-X", "utf8", "-c", pythonRunner(pylibs), bundle]];
    }
    for (const executable of ["lua5.1", "luajit"]) {
        if (spawnSync(executable, ["-e", 'assert(_VERSION == "Lua 5.1")'], { stdio: "ignore", windowsHide: true }).status === 0) {
            const runner = join(output, "run-fixture.lua");
            writeFileSync(runner, runnerSource);
            return bundle => [executable, [runner, bundle]];
        }
    }
}

function buildCompiler() {
    const result = spawnSync("cargo", ["build", "--locked", "--manifest-path", join(root, "builder", "Cargo.toml")], {
        stdio: "inherit", windowsHide: true, env: { ...process.env, CARGO_TARGET_DIR: toolchain },
    });
    if (result.error?.code === "ENOENT") throw new Error("Install Rust with Cargo on PATH to compile the Lua fixtures");
    if (result.status !== 0) throw new Error("Building kumi-pack failed");
}

const isTypeScript = path => /\.tsx?$/.test(path);

function selectFixtures(selection, cwd) {
    if (selection.length && (selection.length > 1 || isTypeScript(selection[0]))) {
        return selection.map(path => resolve(cwd, path));
    }
    const prefix = selection[0];
    return readdirSync(fixtures, { withFileTypes: true })
        .filter(entry => entry.isFile() && isTypeScript(entry.name) && (!prefix || entry.name.startsWith(prefix)))
        .map(entry => join(fixtures, entry.name))
        .sort();
}

export function compileFixture(file, bundle, workspace) {
    // Imported textures use content hashes. Keep them alongside the test bundles, away from live addon output.
    const assets = resolve(dirname(bundle), "assets");
    const result = spawnSync(packer, [
        "--workspace", workspace, "compile", relative(workspace, file), "--tsconfig", "tsconfig.json",
        "--sdk-root", root, "--test-entry", "--addon-assets-dir", assets, "--compile-output", bundle,
    ], { encoding: "utf8", windowsHide: true });
    if (result.error) throw result.error;
    if (result.status === 0) return result.stderr;
    const lines = (result.stderr || result.stdout).split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
    const reported = lines.find(line => line.startsWith("Error: "))?.slice("Error: ".length) ?? lines.at(-1);
    throw new Error("compile: " + (reported ?? "kumi-pack compile failed"));
}

export async function runLuaTests(args, { cwd = process.cwd(), pylibs = process.env.KUMI_PYLIBS ?? "" } = {}) {
    // `--workspace dir` compiles files with that project's tsconfig, such as an addon's benches. It needs explicit files.
    let projectWorkspace = workspace;
    const rest = [...args];
    const option = rest.indexOf("--workspace");
    if (option >= 0) {
        const value = rest[option + 1];
        if (value === undefined || value.startsWith("-")) {
            console.error(`--workspace needs a directory. Usage: ${usage}`);
            return 1;
        }
        projectWorkspace = resolve(cwd, value);
        rest.splice(option, 2);
    }
    const invalid = rest.find(arg => arg.startsWith("-") && arg !== "--require-lua");
    if (invalid) {
        console.error(`Unknown option ${invalid}. Usage: ${usage}`);
        return 1;
    }
    if (projectWorkspace !== workspace && !rest.some(arg => isTypeScript(arg))) {
        console.error(`--workspace needs TypeScript files. Usage: ${usage}`);
        return 1;
    }
    mkdirSync(output, { recursive: true });
    const interpreter = findInterpreter(pylibs);
    if (!interpreter) {
        if (rest.includes("--require-lua")) {
            console.error("Lua 5.1 is required. Use Python with lupa.lua51, lua5.1, or luajit.");
            return 1;
        }
        console.log("SKIP (no Lua 5.1)");
        return 0;
    }
    const files = selectFixtures(rest.filter(arg => arg !== "--require-lua"), cwd);
    if (files.length === 0) {
        console.error("No Lua tests match the selection.");
        return 1;
    }
    buildCompiler();

    let failed = 0;
    for (const file of files) {
        const name = relative(cwd, file).split(sep).join("/");
        const base = projectWorkspace === workspace ? fixtures : projectWorkspace;
        const bundle = join(output, relative(base, file).replace(/[\\/]/gu, "__").replace(/\.tsx?$/u, ".lua"));
        try {
            compileFixture(file, bundle, projectWorkspace);
            const [command, commandArgs] = interpreter(bundle);
            const result = spawnSync(command, commandArgs, { encoding: "utf8", windowsHide: true });
            if (result.error) throw result.error;
            const passed = result.status === 0;
            console.log(`${name}: ${result.stdout.trim() || (passed ? "ok" : `failed (${result.signal ?? result.status})`)}`);
            if (result.stderr) process.stderr.write(result.stderr);
            if (!passed) failed++;
        } catch (error) {
            failed++;
            console.error(`${name}: ${error.message}`);
        }
    }
    console.log(`lua-tests: ${files.length} ${files.length === 1 ? "file" : "files"}, ${failed} failed`);
    return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    process.exitCode = await runLuaTests(process.argv.slice(2));
}
