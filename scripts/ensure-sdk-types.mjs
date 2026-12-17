import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// A fresh SDK checkout has no generated WoW declarations. Keep cached checks usable offline.
if (!existsSync("build/types/wow-api.d.ts")) {
    const cli = fileURLToPath(new URL("./kumi-cli.mjs", import.meta.url));
    execFileSync(process.execPath, [cli, "pack", "wow-api"], { stdio: "inherit", windowsHide: true });
}
