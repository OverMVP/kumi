# Load every addon folder of a Kumi build in TOC order under the WoW mock, log in, run the addon's
# slash commands and pump frames. Fails on activation errors or reported Lua errors.
# Usage: python -I tests/wow-mock/smoke.py <build/addons> [frames] [--reload] [--slash /name] [--starter-guides]
from argparse import ArgumentParser
from pathlib import Path
import os
import sys

if os.environ.get("KUMI_PYLIBS"):
    sys.path.insert(0, os.environ["KUMI_PYLIBS"])
from lupa.lua51 import LuaRuntime

parser = ArgumentParser()
parser.add_argument("addons", type=Path)
parser.add_argument("frames", type=int, nargs="?", default=30)
parser.add_argument("--reload", action="store_true")
parser.add_argument("--slash", help="Toggle the main window twice, waiting for each transition")
parser.add_argument("--starter-guides", action="store_true", help="Exercise the assembled starter guides")
parser.add_argument("--without-playtime", action="store_true", help="Simulate reloading the starter with Playtime disabled")
parser.add_argument("--starter-hud", action="store_true", help="Exercise launcher and combat HUD in the starter")
parser.add_argument("--course", type=int, choices=range(1, 10))
args = parser.parse_args()
addons, mocks = args.addons, Path(__file__).parent
frames = args.frames
read = lambda file: file.read_text(encoding="utf-8-sig")

lua = LuaRuntime(unpack_returned_tuples=True)
assert lua.eval("_VERSION") == "Lua 5.1"
for name in ("wowmock.lua", "wowmock_core.lua"):
    lua.execute(read(mocks / name))
lua.execute(read(mocks / "kumi.lua"))
lua.execute("""
    KUMI_ERRORS = {}
    geterrorhandler = function() return function(message) KUMI_ERRORS[#KUMI_ERRORS + 1] = tostring(message) end end
    local loggedIn = false
    IsLoggedIn = function() return loggedIn end
    function KUMI_LOGIN() loggedIn = true end
    SlashCmdList = SlashCmdList or {}
""")

if args.starter_hud:
    lua.execute(read(mocks / "starter-aura.lua"))

def toc(folder):
    lines = read(folder / (folder.name + ".toc")).splitlines()
    meta = {line[3:].split(":", 1)[0].strip(): line.split(":", 1)[1].strip() for line in lines if line.startswith("## ") and ":" in line}
    files = [line.strip() for line in lines if line.strip().endswith(".lua")]
    return meta, files

folders = sorted(path for path in addons.iterdir() if (path / (path.name + ".toc")).exists())
load = lua.eval("""function(code, chunk, name, owner)
    local fn, syntax = loadstring(code, "@" .. chunk)
    if not fn then error(syntax, 0) end
    return fn(name, owner)
end""")
results = {}
if args.without_playtime:
    lua.execute('C_AddOns.GetAddOnEnableState = function(name) return name == "KumiCheck_playtime" and 0 or 2 end')
for folder in folders:
    if args.without_playtime and folder.name == "KumiCheck_playtime":
        continue
    meta, files = toc(folder)
    if meta.get("LoadOnDemand") == "1":
        print("skip LoadOnDemand " + folder.name)
        continue
    owner = lua.table()
    value = None
    for file in files:
        value = load(read(folder / file), folder.name + "/" + file, folder.name, owner)
    results[folder.name] = value
    lua.globals().MOCK_Fire("ADDON_LOADED", folder.name)
    print("loaded " + folder.name + " (" + ", ".join(files) + ")")

lua.execute("KUMI_LOGIN(); MOCK_Fire('PLAYER_LOGIN')")
lua.globals().MOCK_Fire("PLAYER_ENTERING_WORLD", not args.reload, args.reload)
check = lua.eval("""function(result, name)
    if result == nil or result.addon == nil then return "no addon export" end
    if not result.addon.ok then return "start failed: " .. tostring(result.addon.reason) end
    local activation = result.addon.value.activation.value
    if activation == nil then return "not activated" end
    if not activation.ok then return "activation failed: " .. tostring(activation.reason) end
    return nil
end""")
failed = False
for name, value in results.items():
    problem = check(value, name)
    if problem is not None and problem != "no addon export":
        failed = True
        print("FAIL " + name + ": " + problem)
    elif problem is None:
        print("activated " + name)
pump = lua.eval("""function(count)
    for _ = 1, count do
        for frame in pairs(MOCK_UPDATING) do
            local fn = frame:GetScript("OnUpdate")
            if fn then fn(frame, 0.016) end
        end
        MOCK_RunTimers(true)
    end
end""")
pump(frames)
print("pumped " + str(frames) + " frames")
if args.course:
    lua.execute(read(mocks / "course.lua"), pump, args.course)
elif args.starter_guides:
    lua.execute(read(mocks / "starter-guides.lua"), pump, args.without_playtime, args.starter_hud)
if args.slash:
    key = "KUMI_" + args.slash.lstrip("/").replace("-", "_").upper()
    handler = lua.globals().SlashCmdList[key]
    if handler is None:
        sys.exit(f"Missing slash command {args.slash}")
    for _ in range(2):
        handler("")
        pump(frames)
    print(f"Ran {args.slash} twice with {frames} frames per transition")
else:
    commands = lua.eval("""function()
        local names = {}
        for key, handler in pairs(SlashCmdList) do
            if type(key) == "string" and key:find("^KUMI_") then
                names[#names + 1] = key
                handler("")
                handler("settings")
                handler("")
            end
        end
        return table.concat(names, " ")
    end""")()
    pump(frames)
    print("slash commands run: " + (commands or "none"))
errors = lua.eval("function() return table.concat(KUMI_ERRORS, ' || ') end")()
if errors:
    failed = True
    print("ERRORS: " + errors)
unknown = lua.eval("function() local names = {} for name, count in pairs(MOCK_UNKNOWN) do names[#names + 1] = name .. '=' .. count end table.sort(names) return table.concat(names, ' ') end")()
print("unknown mock methods: " + (unknown or ""))
sys.exit(1 if failed or unknown else 0)
