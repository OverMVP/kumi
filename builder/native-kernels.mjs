import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lowerSignalFactory, sha256, signalIntrinsic } from "./src/ts-lower.mjs";

export async function prepareSignalKernel({ ts, program, sdkRoot, output, pack }) {
    const lowered = lowerSignalFactory(ts, program, sdkRoot);
    const scratch = await mkdtemp(join(output, "kumi-native-"));
    let lua;
    try {
        const ir = join(scratch, "signal.ir");
        const target = join(scratch, "signal.lua");
        await writeFile(ir, lowered.ir);
        execFileSync(pack, ["emit-native", "--ir", ir, "--out", target], { windowsHide: true });
        lua = await readFile(target, "utf8");
    } finally {
        // Only files created above belong to this invocation.
        await rm(join(scratch, "signal.ir"), { force: true });
        await rm(join(scratch, "signal.lua"), { force: true });
        await rmdir(scratch);
    }
    if (!lua.startsWith(`-- kumi-native-1 / SignalFactoryV1 / ${lowered.source}\n`)) {
        throw new Error("Signal emitter returned a mismatched native module");
    }
    let replaced = false;
    return {
        ir: lowered.ir,
        lua,
        plugin: {
            afterPrint(_program, _options, _host, files) {
                const candidates = files.filter(file => program.getSourceFile(file.fileName)
                    && realpathSync(file.fileName) === lowered.canonical);
                if (replaced || candidates.length !== 1) throw new Error("Expected one printed Signal factory in its provider");
                candidates[0].code = lua;
                candidates[0].sourceMapNode = undefined;
                replaced = true;
            },
        },
        manifest(bundle, destination) {
            if (!replaced) throw new Error("Native Signal factory was not emitted");
            return {
                schema: "kumi-native-1",
                target: "5.1",
                intrinsic: signalIntrinsic.operation,
                abi: { export: "createSignalFactory", receiver: "none", arity: 3, returns: "scalar" },
                module: "kumi.src.signal-kernel",
                imports: [],
                sdk: signalIntrinsic.file,
                compiler: "kumi-pack/0.1.0",
                source: lowered.source,
                fingerprint: lowered.fingerprint,
                ir: sha256(lowered.ir),
                lua: sha256(lua),
                provider: destination,
                bundle: sha256(bundle),
            };
        },
    };
}
