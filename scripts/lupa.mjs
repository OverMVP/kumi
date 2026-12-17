import { spawnSync } from "node:child_process";

export function findLupa(pylibs = process.env.KUMI_PYLIBS) {
    const path = pylibs ? "import sys; sys.path.insert(0, " + JSON.stringify(pylibs) + "); " : "";
    const args = ["-I", "-X", "utf8", "-c", path + "from lupa.lua51 import LuaRuntime"];
    return ["python", "python3"].find(command =>
        spawnSync(command, args, { stdio: "ignore", windowsHide: true }).status === 0);
}
