import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { bindButtonMove } from "../../wow/action-button";
import type { Button } from "../../wow/frames";
declare function loadstring(this: void, s: string): (this: void) => void;
declare const gripButton: Button;
import { createElement, type UIElement } from "@kumi/core";
import { useDragDrop, useResize, Draggable, Resizable } from "kumi/ui";
declare function error(this: void, msg: string): never;
const runtime = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
);
const scope = runtime.scope();
let width = 130,
    height = 75,
    locked = false,
    destination = 0,
    writes = 0;
const setup = withReactiveScope(scope, () => {
    const size = useResize({
        width: () => width,
        height: () => height,
        horizontal: [100, 200],
        vertical: [50, 120],
        disabled: () => locked,
        commit: (x, y) => {
            width = x;
            height = y;
            writes++;
        },
    });
    const reorder = useDragDrop<number, number>({
        project: (index, _x, y) => index - Math.round(y / 20),
        commit: (_, to) => {
            destination = to;
            writes++;
        },
    });
    const grip: UIElement = <Resizable.Handle binding={size} />;
    const row: UIElement = <Draggable.Handle binding={reorder.handle(1)} />;
    return { grip, size, reorder, row };
});
if (!setup.ok) error(setup.reason);
const { grip, size, reorder, row } = setup.value;
if (grip.kind !== "button" || row.kind !== "button") error("Extra surface");
grip.props.onMove?.(100, -10);
if (size.draft.value?.width !== 200 || size.draft.value?.height !== 85 || width !== 130) error("Draft constraints");
grip.props.onMoveCancel?.();
if (size.draft.value !== undefined || writes !== 0) error("Hidden grip");
grip.props.onMove?.(10, -10);
locked = true;
grip.props.onMoveEnd?.(12, -10);
if (writes !== 0) error("Locked on release");
locked = false;
grip.props.onMove?.(10, 2);
grip.props.onMoveEnd?.(12, 40);
if (Number(width) !== 142 || height !== 50 || Number(writes) !== 1) error("Commit final delta once");
row.props.onMove?.(0, -20);
reorder.interrupt();
row.props.onMove?.(0, -40);
row.props.onMoveEnd?.(0, -40);
if (Number(writes) !== 1 || reorder.draft.value !== undefined) error("List changed during gesture");
row.props.onMove?.(0, -20);
row.props.onMoveEnd?.(0, -40);
if (destination !== 3 || Number(writes) !== 2) error("New gesture");
loadstring(`
local host, combat, x, y = nil,false,100,100
function InCombatLockdown() return combat end
function GetCursorPosition() return x,y end
function CreateFrame()
    host = {scripts={},events={}}
    function host:SetScript(s,f) self.scripts[s]=f end
    function host:RegisterEvent(e) self.events[e]=true return true end
    function host:UnregisterEvent(e) self.events[e]=nil end
    function host:IsEventRegistered(e) return self.events[e]==true end
    return host
end
gripButton={scripts={}}
function gripButton:RegisterForDrag(key) assert(key=="LeftButton") end
function gripButton:SetScript(s,f) self.scripts[s]=f end
function gripButton:HookScript(s,f) self.scripts[s]=f end
function gripButton:IsEnabled() return true end
function gripButton:GetEffectiveScale() return 2 end
function dragGrip()
    gripButton.scripts.OnDragStart(gripButton)
    x,y=x+20,y-12
    gripButton.scripts.OnUpdate(gripButton)
end
function cancelGrip()
    combat=true
    assert(host.events.PLAYER_REGEN_DISABLED)
    host.scripts.OnEvent(host,"PLAYER_REGEN_DISABLED")
    assert(gripButton.scripts.OnUpdate==nil)
    combat=false
    gripButton.scripts.OnDragStop(gripButton)
end
`)();
const failed = bindButtonMove(gripButton, scope, grip.props);
if (failed) error(failed.reason);
loadstring("dragGrip()")();
function previewWidth() {
    return size.draft.value?.width;
}
if (previewWidth() !== 152) error("Native effective scale");
loadstring("cancelGrip()")();
if (previewWidth() !== undefined || Number(writes) !== 2) error("Combat did not cancel grip");
row.props.onMove?.(0, -20);
scope.dispose();
loadstring("assert(gripButton.scripts.OnDragStart==nil and gripButton.scripts.OnDragStop==nil)")();
row.props.onMoveEnd?.(0, -20);
if (reorder.draft.value !== undefined || Number(writes) !== 2) error("Released owner");
