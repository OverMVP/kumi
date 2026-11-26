import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";

export const signalIntrinsic = {
    file: "src/signal-kernel.ts",
    module: "src/signal-kernel",
    operation: "SignalFactoryV2",
    abi: "createSignalFactory\tno-self\t3\tscalar",
    fingerprint: readFileSync(new URL("./signal-kernel.fingerprint", import.meta.url), "utf8").trim(),
};

export const sha256 = value => createHash("sha256").update(value).digest("hex");

export function lowerSignalFactory(ts, program, sdkRoot, input = resolve(sdkRoot, signalIntrinsic.file)) {
    const canonical = realpathSync(resolve(sdkRoot, signalIntrinsic.file));
    const file = program.getSourceFile(input);
    if (!file || realpathSync(file.fileName) !== canonical) {
        throw new Error(`${input}: expected the Signal factory of the selected SDK`);
    }

    const checker = program.getTypeChecker();
    const module = checker.getSymbolAtLocation(file);
    const [factory, ...otherExports] = module ? checker.getExportsOfModule(module) : [];
    const declaration = factory?.valueDeclaration;
    const invalid = (node, message) => {
        const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
        throw new Error(`${file.fileName}:${line + 1}:${character + 1}: ${message}`);
    };
    if (!declaration || declaration.getSourceFile() !== file || !ts.isFunctionDeclaration(declaration)
        || !declaration.body || factory.name !== "createSignalFactory" || otherExports.length !== 0) {
        invalid(file, "expected the canonical createSignalFactory export");
    }
    // No outgoing runtime edges. Type-only imports do not introduce a loader cycle.
    for (const statement of file.statements) {
        if (statement === declaration || ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
        invalid(statement, "the native Signal module may only have type imports and the factory declaration");
    }
    const type = checker.getTypeOfSymbolAtLocation(factory, declaration);
    if (type.getCallSignatures().length !== 1 || declaration.parameters.length !== 3) {
        invalid(declaration, "unsupported createSignalFactory ABI");
    }

    // This intrinsic implements one specific fallback body. Include its type syntax
    // in the proof so a changed callback receiver or arity also fails admission.
    const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
    const fingerprint = sha256(printer.printFile(file));
    if (fingerprint !== signalIntrinsic.fingerprint) {
        invalid(declaration, `SignalFactoryV2 source changed (${fingerprint}); review the native lowering`);
    }
    const source = sha256(file.text);
    const start = file.getLineAndCharacterOfPosition(declaration.getStart(file));
    const end = file.getLineAndCharacterOfPosition(declaration.end);
    const ir = [
        "kumi-native-1",
        "target\t5.1",
        `module\t${signalIntrinsic.module}`,
        `intrinsic\t${signalIntrinsic.operation}`,
        `source\t${source}`,
        `fingerprint\t${fingerprint}`,
        `span\t${start.line + 1}\t${start.character + 1}\t${end.line + 1}\t${end.character + 1}`,
        `export\t${signalIntrinsic.abi}`,
        "imports\t0",
        "end",
        "",
    ].join("\n");
    return { canonical, ir, source, fingerprint };
}
