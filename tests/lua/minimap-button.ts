import { createRuntime } from "../../src/runtime";
import { bindMinimapButton, minimapOffset } from "../../wow/minimap";
import type { Button } from "../../wow/frames";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function testLauncher(this: void): Button;
declare function dragLauncher(this: void): void;
declare function resizeMap(this: void): void;

loadstring(`
    function InCombatLockdown() return false end
    function GetCursorPosition() return 200, 400 end
    local button = {}
    Minimap = {}
    function Minimap:GetCenter() return 100, 100 end
    function Minimap:GetEffectiveScale() return 2 end
    function Minimap:GetWidth() return 160 end
    function Minimap:GetHeight() return self.height or 160 end
    for _, frame in ipairs({Minimap, button}) do
        function frame:IsForbidden() return false end
        function frame:IsProtected() return false end
        function frame:HasScript() return true end
        function frame:HookScript(kind, callback) self[kind] = callback end
    end
    function button:GetScript(kind) return self[kind] end
    function button:SetScript(kind, callback) self[kind] = callback end
    function button:RegisterForDrag(key) self.key = key end
    function testLauncher() return button end
    function dragLauncher()
        assert(button.key == "LeftButton")
        button:OnDragStart("LeftButton")
        button:OnUpdate(0.01)
        button:OnDragStop()
        assert(button.OnUpdate == nil)
    end
    function resizeMap()
        Minimap.height = 200
        Minimap:OnSizeChanged(160, 200)
    end
`)();

const runtime = createRuntime(() => () => {}, undefined, protect);
const scope = runtime.scope();
let x = 0, y = 0, saves = 0;
const binding = bindMinimapButton(scope, testLauncher(), {
    direction: { x: 1, y: 0 },
    place: anchor => { x = anchor.x; y = anchor.y; },
    save: () => { saves++; },
});
if (!binding.ok) error(binding.reason);
function check(left: number, top: number, count: number) {
    if (x !== left || y !== top || saves !== count) error("Incorrect minimap placement or persistence");
}
check(80, 0, 0);
dragLauncher();
check(0, 80, 1);
resizeMap();
check(0, 100, 1);
binding.value();
if (testLauncher().GetScript("OnDragStart") !== undefined) error("Drag handler leaked");
if (minimapOffset(0, 0, 160, 160) !== undefined || minimapOffset(1, -1, 160, 160, 2, true)?.y !== -78) error("Bad rim");
print("minimap-button ok");
