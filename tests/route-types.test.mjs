import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

test("starter registers generated routes and module pages across navigation APIs", () => {
    const { options } = ts.getParsedCommandLineOfConfigFile(resolve("tsconfig.json"), {}, ts.sys);
    const paths = resolve("tests/generated-paths.ts");
    const entry = resolve("tests/route-consumer.ts");
    const sources = new Map([
        [paths, 'export type RoutePath = "/home" | "/settings";'],
        [entry, `
            import type { ModuleWindow } from "@kumi/core";
            import { useWindow } from "@kumi/wow";
            import { useNavigation, type LinkProps } from "@kumi/router";
            const win = useWindow();
            win.open("/home");
            win.toggle("/playtime");
            win.navigate("/settings");
            const path: "/home" | "/settings" | "/playtime" | undefined = win.path;
            const start: ModuleWindow["start"] = "/home";
            const link: LinkProps["to"] = "/settings";
            // @ts-expect-error Unknown initial route
            const badStart: ModuleWindow["start"] = "/typo";
            // @ts-expect-error Unknown link target
            const badLink: LinkProps["to"] = "/typo";
            // @ts-expect-error Unknown open target
            win.open("/typo");
            // @ts-expect-error Unknown toggle target
            win.toggle("/typo");
            // @ts-expect-error Unknown navigation target
            win.navigate("/typo");
            const nav = useNavigation();
            if (nav.ok) {
                nav.value.navigate("/home");
                // @ts-expect-error Unknown context target
                nav.value.navigate("/typo");
            }
        `],
    ]);
    options.paths["@kumi/routes/paths"] = [paths];
    const host = ts.createCompilerHost(options);
    const { readFile, fileExists } = host;
    host.readFile = file => sources.get(resolve(file)) ?? readFile(file);
    host.fileExists = file => sources.has(resolve(file)) || fileExists(file);
    const program = ts.createProgram([entry, resolve("templates/addon/src/app/routes.d.ts")], options, host);
    const diagnostics = program.getSemanticDiagnostics(program.getSourceFile(entry));
    assert.equal(ts.formatDiagnostics(diagnostics, host), "");
});
