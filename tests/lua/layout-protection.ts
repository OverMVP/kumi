import { ref } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import type { Frame, FrameParent } from "../../wow/frames";
import { attachLayoutItem, mountLayoutRoot, validateLayoutParent } from "../../wow/layout-view";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

class Region {
    protectedState: unknown = false;
    explicitlyProtected: unknown = false;
    canChange: unknown = true;
    restricted: unknown = false;
    forbidden = false;
    writes = 0;
    shown = true;
    width = 300;
    height = 180;

    constructor(readonly name: string, readonly parent?: Region, readonly kind = "Frame") {}

    GetObjectType() { return this.kind; }
    GetDebugName() { return this.name; }
    GetParent() { return this.parent; }
    GetEffectiveScale() { return 1; }
    IsForbidden() { return this.forbidden; }
    IsProtected(): LuaMultiReturn<[unknown, unknown]> { return $multi(this.protectedState, this.explicitlyProtected); }
    CanChangeProtectedState() { return this.canChange; }
    IsAnchoringRestricted() { return this.restricted; }
    IsShown() { return this.shown; }
    HasScript() { return true; }
    HookScript() {}
    GetSize(): LuaMultiReturn<[number, number]> { return $multi(this.width, this.height); }
    ClearAllPoints() { this.writes++; }
    SetPoint() { this.writes++; }
    SetSize(width: number, height: number) { this.writes++; this.width = width; this.height = height; }
    SetShown(shown: boolean) { this.writes++; this.shown = shown; }
}

const asFrame = (region: Region) => region as unknown as Frame;
const asParent = (region: Region) => region as unknown as FrameParent;
const native = api as unknown as {
    InCombatLockdown(this: void): boolean;
    issecretvalue(this: void, value: unknown): boolean;
    GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]>;
    CreateFrame(this: void): EventFrame;
};
interface EventFrame {
    SetScript(this: object, script: string, handler: (this: void) => void): void;
    RegisterEvent(this: object, name: string): boolean;
    UnregisterEvent(this: object, name: string): boolean;
    IsEventRegistered(this: object, name: string): boolean;
}
let combat = false;
let wake: ((this: void) => void) | undefined;
let registrations = 0;
const secret = {};
native.InCombatLockdown = () => combat;
native.issecretvalue = value => value === secret;
native.GetPhysicalScreenSize = () => $multi(1920, 768);
// Each event frame keeps its own registrations. Only the combat-end frame drives `wake`.
native.CreateFrame = () => {
    const events = new Set<string>();
    let handler: ((this: void) => void) | undefined;
    const frame: EventFrame = {
        SetScript(this: object, _script, next) {
            handler = next;
            if (events.has("PLAYER_REGEN_ENABLED")) wake = next;
        },
        RegisterEvent(this: object, name) {
            events.add(name);
            if (name === "PLAYER_REGEN_ENABLED") {
                registrations++;
                if (handler !== undefined) wake = handler;
            }
            return true;
        },
        UnregisterEvent(this: object, name) { return events.delete(name); },
        IsEventRegistered(this: object, name) { return events.has(name); },
    };
    return frame;
};

const world = new Region("WorldFrame");
const top = new Region("UIParent", world);
top.protectedState = true;
top.explicitlyProtected = true; // FrameXML declares UIParent protected="true" (12.1.5 client).
top.canChange = false;
const host = new Region("Settings", top, "Frame");
const root = new Region("SettingsBody", host, "ScrollFrame");
const child = new Region("Preview", root, "Button");
const secure = new Region("SecurePreview", root, "Button");
secure.protectedState = secure.explicitlyProtected = true;

combat = true;
check(validateLayoutParent(asFrame(root), asParent(host)).ok,
    "An unprotected layout and anchor below a read-only, explicitly protected UIParent are safe in combat");
host.explicitlyProtected = true;
host.protectedState = true;
combat = false;
const explicit = validateLayoutParent(asFrame(root), asParent(host));
check(!explicit.ok && explicit.reason.includes("layout anchor: Frame Settings") && root.writes === 0,
    "An explicitly protected anchor is rejected with a named diagnostic and no writes");
host.explicitlyProtected = false;
check(validateLayoutParent(asFrame(root), asParent(host)).ok, "A capable inherited anchor is accepted out of combat");
host.canChange = false;
check(!validateLayoutParent(asFrame(root), asParent(host)).ok, "Inherited geometry requires an affirmative native capability");
host.canChange = true;
host.restricted = true;
check(!validateLayoutParent(asFrame(root), asParent(host)).ok, "Anchor restrictions remain enforced");
host.restricted = false;
host.protectedState = secret;
check(!validateLayoutParent(asFrame(root), asParent(host)).ok, "An opaque protection return fails closed");
host.protectedState = false;
top.forbidden = true;
check(!validateLayoutParent(asFrame(root), asParent(host)).ok, "A forbidden ancestor remains inaccessible");
top.forbidden = false;

const failures: string[] = [];
const runtime = createRuntime(() => () => {}, result => { failures.push(result.reason); }, protect);
const scope = runtime.scope();
const height = ref(28);
const shown = ref(true);
const directScope = runtime.scope();
const direct = mountLayoutRoot(asFrame(new Region("HudRoot", top)), asParent(top), {}, directScope);
check(direct.ok, "A layout root parented to the explicitly protected UIParent only reads it and mounts: " + (direct.ok ? "" : direct.reason));
directScope.dispose();
const mounted = mountLayoutRoot(asFrame(root), asParent(host), { fullWidth: true }, scope);
if (!mounted.ok) error(mounted.reason);
const denied = attachLayoutItem(mounted.value.group, asFrame(secure), asParent(root), { height: 24 }, scope);
check(!denied.ok && secure.writes === 0, "A real secure button cannot receive layout geometry or visibility writes");
const normal = attachLayoutItem(mounted.value.group, asFrame(child), asParent(root), { height, shown }, scope);
if (!normal.ok) error(normal.reason);
function flush() {
    for (let frame = 0; frame < 20; frame++) if (scope.scheduler.frames.step(true) === 0) return;
    error("Layout queue did not settle");
}
flush();
check(child.shown && child.height === 28, "Unprotected preview receives its first layout");

combat = true;
child.protectedState = true;
child.canChange = false;
const writes = child.writes;
normal.value.visibility(false);
shown.value = false;
for (let index = 0; index < 8; index++) { height.value++; flush(); }
check(child.writes === writes && child.shown && failures.length === 0 && registrations === 1,
    "Blocked geometry and visibility defer once during combat without unsafe writes or repeated errors");
combat = false;
child.canChange = true;
wake?.();
flush();
check(!child.shown && child.writes === writes + 1, "The deferred hide is applied once after combat even outside flow");
normal.value.visibility(true);
shown.value = true;
flush();
check(child.shown && child.height === 36 && failures.length === 0, "Later updates use the current size and visibility");

// A change inside a fixed HUD cell must not remeasure a neighboring text column.
const panel = new Region("Party", root);
const panelWidth = ref(120);
const branch = attachLayoutItem(mounted.value.group, asFrame(panel), asParent(root),
    { width: panelWidth, height: 48, style: { display: "flex", padding: 2 } }, scope, true);
if (!branch.ok) error(branch.reason);
const icon = new Region("Icon", panel);
const iconWidth = ref(12);
const nested = attachLayoutItem(branch.value.group, asFrame(icon), asParent(panel), { width: iconWidth, height: 14 }, scope);
if (!nested.ok) error(nested.reason);
const label = new Region("Name", root);
let reads = 0;
const peer = attachLayoutItem(mounted.value.group, asFrame(label), asParent(root), {}, scope, false, () => {
    reads++;
    return { width: 40, height: 10 };
});
if (!peer.ok) error(peer.reason);
flush();
const before = reads;
const allocated = panel.width;
const writesBefore = panel.writes;
iconWidth.value = 24;
flush();
check(before > 0 && reads === before && panel.writes === writesBefore && icon.width === 24, "Only the fixed branch solves");
iconWidth.value = 26;
panelWidth.value = 140;
flush();
// 300 available, shrink the 300 + 140 + 40 run in proportion, then snap both edges.
check(reads > before && panel.width > allocated && panel.width === 88 && icon.width === 26,
    "Changing the boundary also measures siblings and reapplies shrink");
const beforeBlock = reads;
combat = true;
icon.protectedState = true;
icon.canChange = false;
iconWidth.value = 28;
flush();
check(icon.width === 26 && reads === beforeBlock, "Partial layout cannot bypass lockdown");
iconWidth.value = 30;
flush();
combat = false;
icon.canChange = true;
wake?.();
flush();
check(icon.width === 30 && reads > beforeBlock && failures.length === 0, "Recovery revalidates the full current tree");
scope.dispose();
