import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(import.meta.resolve("__KUMI_PACKAGE__/scripts/kumi-cli.mjs"));
const mode = process.argv[2];
if (mode !== "types" && mode !== "build") throw new Error("Expected types or build");

function pack(...args) {
    const child = spawnSync(process.execPath, ["--v8-pool-size=1", cli, "pack", ...args], {
        stdio: "inherit", windowsHide: true,
    });
    if (child.error) throw child.error;
    if (child.status !== 0) process.exit(child.status ?? 1);
}

if (!existsSync("build/types/wow-api.d.ts")) pack("wow-api");
if (mode === "build") {
    const addon = "build/addons/__ADDON_NAME__";
    mkdirSync(addon, { recursive: true });
    pack("compile", "src/app/main.tsx", "--tsconfig", "tsconfig.json", "--addon-entry",
        "--compile-output", addon + "/__ADDON_NAME__.lua");
    copyFileSync("__ADDON_NAME__.toc", addon + "/__ADDON_NAME__.toc");
    console.log("Addon available at " + addon);
}
