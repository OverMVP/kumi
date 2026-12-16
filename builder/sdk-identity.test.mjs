import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { sdkIdentity } from "./sdk-identity.mjs";

test("SDK declarations survive a linked package and renamed re-export without recognizing user code", t => {
    const dir = mkdtempSync(join(tmpdir(), "kumi-identity-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const sdk = join(dir, "sdk");
    mkdirSync(join(sdk, "src"), { recursive: true });
    symlinkSync(sdk, join(dir, "linked"), "junction");
    writeFileSync(join(sdk, "src/reactive-scope.ts"), "export function computed() {}");
    writeFileSync(join(sdk, "index.ts"), 'export { computed as derive } from "./src/reactive-scope";');
    const entry = join(dir, "entry.ts");
    writeFileSync(entry, 'import { derive as track } from "./linked/index"; function computed() {}');
    const program = ts.createProgram([entry], { noLib: true, types: [] });
    const checker = program.getTypeChecker();
    const [alias, local] = program.getSourceFile(entry).statements;
    const target = checker.getAliasedSymbol(checker.getSymbolAtLocation(alias.importClause.namedBindings.elements[0].name));
    const identity = sdkIdentity(ts, realpathSync(sdk));
    assert.equal(identity.computedMarker(target), true);
    assert.equal(identity.computedMarker(checker.getSymbolAtLocation(local.name)), false);
    assert.equal(identity.sdkPath(target.valueDeclaration), "src/reactive-scope.ts");
});
