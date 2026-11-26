import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareSignalKernel } from "../builder/native-kernels.mjs";
import { lowerSignalFactory } from "../builder/src/ts-lower.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = Object.fromEntries(Array.from({ length: process.argv.slice(2).length / 2 }, (_, index) =>
    process.argv.slice(2 + index * 2, 4 + index * 2)));
if (!args["--pack"] || !args["--baseline"] || !args["--out"]) {
    throw new Error("Usage: bench-native-signal.mjs --pack <exe> --baseline <git-rev> --out <dir> [--iterations <count>]");
}
const output = resolve(args["--out"]);
const iterations = Number(args["--iterations"] ?? 10000);
if (!Number.isSafeInteger(iterations) || iterations < 1) throw new Error("Expected positive iteration count");
const pack = resolve(args["--pack"]);
await mkdir(output, { recursive: true });

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { Transpiler } = require("typescript-to-lua");
const config = join(root, "tsconfig.json");
const input = join(root, "tests/lua/signal-kernel-probe.ts");
const reactivity = join(root, "src/reactivity.ts");
const fallback = execFileSync("git", ["show", `${args["--baseline"]}:src/reactivity.ts`], { cwd: root, encoding: "utf8" });
const display = { getCurrentDirectory: () => root, getCanonicalFileName: path => path, getNewLine: () => "\n" };

function typedProgram(label) {
    const { config: settings } = ts.readConfigFile(config, ts.sys.readFile);
    const { options } = ts.convertCompilerOptionsFromJson(settings.compilerOptions, root, config);
    Object.assign(options, {
        configFilePath: config, pathsBasePath: root, rootDir: root, noEmit: false, noImplicitSelf: true,
        luaTarget: "5.1", luaLibImport: "require", luaBundle: join(output, label + ".lua"), luaBundleEntry: input,
    });
    const host = ts.createCompilerHost(options);
    const read = host.readFile;
    if (label === "P0") host.readFile = file => resolve(file) === reactivity ? fallback : read(file);
    const program = ts.createProgram([input], options, host);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    if (diagnostics.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, display));
    return program;
}

for (const label of ["P0", "A", "B"]) {
    const program = typedProgram(label);
    const native = label === "B" ? await prepareSignalKernel({ ts, program, sdkRoot: root, output, pack }) : undefined;
    const result = new Transpiler().emit({ program, plugins: native ? [native.plugin] : [] });
    if (result.diagnostics.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(result.diagnostics, display));
    if (native) {
        const lowered = lowerSignalFactory(ts, program, root);
        for (const [label, invalid] of [
            ["schema", lowered.ir.replace("kumi-native-1", "kumi-native-2")],
            ["imports", lowered.ir.replace("imports\t0", "imports\t1")],
            ["trailing", lowered.ir + "unexpected\n"],
        ]) {
            const path = join(output, `invalid-${label}.ir`);
            await writeFile(path, invalid);
            const result = spawnSync(pack, ["emit-native", "--ir", path, "--out", join(output, "invalid.lua")], { encoding: "utf8" });
            if (result.status !== 1 || !result.stderr.includes("Unsupported native IR")) throw new Error(`Invalid ${label} was not rejected`);
        }
        await writeFile(join(output, "signal.ir"), native.ir);
        await writeFile(join(output, "signal.lua"), native.lua);
    }
}

const run = String.raw`
import json, pathlib, sys
if sys.argv[1]: sys.path.insert(0, sys.argv[1])
import lupa
from lupa.lua51 import LuaRuntime
directory, iterations = pathlib.Path(sys.argv[2]), int(sys.argv[3])
report = {"lupa": lupa.__version__, "iterations": iterations, "stride": 100, "runs": {}}
for mode in ("P0", "A", "B"):
    vm = LuaRuntime(unpack_returned_tuples=True)
    assert vm.eval("_VERSION") == "Lua 5.1"
    vm.execute("MOCK_SECRETS = {}; function issecretvalue(v) return MOCK_SECRETS[v] == true end")
    module = vm.execute((directory / (mode + ".lua")).read_text(encoding="utf-8"))
    assert module.semanticControls()
    measure = vm.eval("""function(run, count)
        local instructions = 0
        collectgarbage("collect")
        debug.sethook(function() instructions = instructions + 100 end, "", 100)
        local value = run(count)
        debug.sethook()
        return instructions, value
    end""")
    report["runs"][mode] = {key: measure(module[key], iterations)
                            for key in sorted(module.keys()) if key != "semanticControls"}
    assert all(value == report["runs"]["P0"][key][1]
               for key, (_, value) in report["runs"][mode].items())
print(json.dumps(report, indent=2))
`;
const python = spawnSync("python", ["-I", "-X", "utf8", "-c", run, process.env.KUMI_PYLIBS ?? "", output, String(iterations)],
    { encoding: "utf8", windowsHide: true });
if (python.status !== 0) throw new Error(python.stderr || python.error?.message || "Lua 5.1 probe failed");
await writeFile(join(output, "micro.json"), python.stdout);
process.stdout.write(python.stdout);
