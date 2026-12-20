import { createElement, ref, type ElementRef, type NativeStyle, type UINode } from "@kumi/core";
import { Nameplates } from "@kumi/ui";
import { createRuntime } from "../../src/runtime";
import type { Frame, FrameParent } from "../../wow/frames";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function assert(this: void, value: unknown, message: string): asserts value;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function sample(this: void, run: () => void): number;
declare function verify(this: void, regions: number, text: string, value: number): void;
declare function resetRegions(this: void): void;
declare const parent: FrameParent;

// Use the real native view and keyed rows. Only the game regions and driver are stand-ins.
loadstring(`
function InCombatLockdown() return false end
local methods, count, label, health = {}, 0
local mt = {__index = methods}
local function noop() end
parent = setmetatable({kind="Frame"}, mt)
function CreateFrame(kind, _, owner)
    if owner then count = count + 1 end
    return setmetatable({kind=kind, owner=owner, shown=true}, mt)
end
function methods:GetObjectType() return self.kind end
function methods:CreateFontString() return CreateFrame("FontString",nil,self) end
function methods:SetText(v) label=v end
function methods:SetValue(v) health=v end
function methods:GetWidth() return 146 end
function methods:GetHeight() return 30 end
function methods:IsShown() return self.shown end
function methods:IsVisible() return self.shown end
function methods:GetParent() return self.owner end
function methods:GetSize() return 146,30 end
function methods:GetEffectiveScale() return 1 end
function methods:IsProtected() return false,false end
function methods:IsForbidden() return false end
function GetPhysicalScreenSize() return 1024,768 end
function methods:RegisterEvent(name) self[name]=true return true end
function methods:UnregisterEvent(name) self[name]=nil return true end
function methods:IsEventRegistered(name) return self[name]==true end
function methods:HasScript() return true end
function methods:SetScript(key,fn) self[key]=fn end
function methods:HookScript() end
function methods:SetShown(v)
    if self.shown==v then return end
    self.shown=v
    if v and self.OnShow then self:OnShow() end
    if not v and self.OnHide then self:OnHide() end
end
function methods:Show() self:SetShown(true) end
function methods:Hide() self:SetShown(false) end
for _,k in ipairs({"SetPoint","ClearAllPoints","SetAllPoints","SetSize","SetWidth","SetHeight",
    "Clear","EnableMouse","SetStatusBarTexture","SetMinMaxValues","SetFontObject","SetJustifyH","SetJustifyV",
    "SetTextColor","SetDrawLayer","SetAlpha","SetWordWrap","SetMaxLines","SetParent"}) do
    methods[k]=noop
end
function sample(run)
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    local ok, err = pcall(run)
    local delta = collectgarbage("count") - before
    collectgarbage("restart")
    if not ok then error(type(err)=="table" and err.message or err) end
    return delta
end
function verify(regions, text, value)
    assert(count==regions, "region count: "..count.." expected "..regions)
    assert(label==text, "text: "..tostring(label))
    assert(health==value, "health: "..tostring(health))
end
function resetRegions() count,label,health=0,nil,nil end
`)();

function slot(index: number) {
    return { index, shown: ref(true), health: ref(80), first: ref("First"), second: ref("Second"), swapped: ref(false) };
}
type Slot = ReturnType<typeof slot>;
const center = { point: "CENTER" } as const;
const carrier: NativeStyle = { display: "flex", alignItems: "center", justifyContent: "center" };

function Label({ owner }: { owner: Slot }) {
    return <span value={() => owner.swapped.value ? owner.second.value : owner.first.value} />;
}
function Visual(props: { owner: Slot; children?: UINode; surfaceRef?: ElementRef<"frame">; onShow?(this: void): void }) {
    return (
        <div width={146} height={30} shown={props.owner.shown} ref={props.surfaceRef} onShow={props.onShow}>
            <statusbar min={0} max={100} value={props.owner.health} />
            {props.children}
        </div>
    );
}

function exercise(compound: boolean, warm: boolean) {
    resetRegions();
    const runtime = createRuntime(() => () => {}, failure => { throw new Error(failure.reason); }, protect);
    const size = 20;
    const rows: Slot[] = [];
    for (let i = 1; i <= size; i++) rows.push(slot(i));
    const slots = ref(rows);
    let carriers = 0, surfaces = 0;
    const driver = {
        slots,
        bind: (index: number, frame: Frame | undefined, owner: Slot) => {
            assert(rows[index - 1] === owner, "Carrier owner");
            carriers += frame === undefined ? -1 : 1;
        },
        bindSurface: (index: number, frame: Frame | undefined, owner: Slot) => {
            assert(rows[index - 1] === owner, "Surface owner");
            surfaces += frame === undefined ? -1 : 1;
        },
        presentSurface: (owner: Slot) => rows[owner.index - 1] === owner,
    };
    function render() {
        if (compound) return (
            <Nameplates.Root driver={driver}>
                <Nameplates.Plate render={(owner: Slot, children) => <Visual owner={owner}>{children}</Visual>}>
                    <Nameplates.Custom render={(owner: Slot) => <Label owner={owner} />} />
                </Nameplates.Plate>
            </Nameplates.Root>
        );
        return (
            <div width={1} height={1}>
                {slots.value.map(owner => (
                    <div key={owner.index} width={1} height={1} style={carrier} nativeRelativeLayout anchor={center}
                        ref={frame => driver.bind(owner.index, frame, owner)}>
                        <Visual owner={owner} surfaceRef={frame => driver.bindSurface(owner.index, frame, owner)}
                            onShow={() => driver.presentSurface(owner)}>
                            <Label owner={owner} />
                        </Visual>
                    </div>
                ))}
            </div>
        );
    }
    let release: () => void;
    const mount = sample(() => {
        const mounted = mountNative(parent, runtime, render);
        if (!mounted.ok) throw new Error(mounted.reason);
        const view = mounted.value;
        release = () => assert(view.dispose().ok, "Dispose pool");
        runtime.frameJobs.step(true);
    });
    const regions = 1 + size * 5; // Pool, then row host, carrier, surface, bar and text per slot.
    assert(carriers === size && surfaces === size, "Bound pool");
    verify(regions, "First", 80);
    const active = rows[0]!;
    const update = sample(() => {
        active.first.value = "Updated";
        active.health.value = 25;
        runtime.frameJobs.step(true);
    });
    verify(regions, "Updated", 25);
    const rebind = sample(() => {
        active.swapped.value = true;
        active.health.value = 100;
        runtime.frameJobs.step(true);
    });
    verify(regions, "Second", 100);
    active.first.value = "Stale";
    runtime.frameJobs.step(true);
    const idle = sample(() => { runtime.frameJobs.step(true); });
    verify(regions, "Second", 100);
    const dispose = sample(() => release());
    active.second.value = "Gone";
    active.health.value = 0;
    runtime.frameJobs.step(true);
    assert(Number(carriers) === 0 && Number(surfaces) === 0, "Released pool");
    verify(regions, "Second", 100);
    if (!warm) print((compound ? "Nameplates.Root" : "Manual") + " 20 slots, " + regions +
        " regions, mount/update/rebind/idle/dispose KiB " + mount + "/" + update + "/" + rebind + "/" + idle + "/" + dispose);
    return mount;
}
exercise(false, true);
exercise(true, true);
const manual = exercise(false, false);
const compound = exercise(true, false);
assert(compound <= manual, "Owned slots should avoid forwarding bindings on mount");

// A new slot can replace an old one at the same index before the previous refs detach.
function lifecycle() {
    resetRegions();
    const jobs = new Set<() => void>();
    let problem = "";
    const runtime = createRuntime((_, job) => {
        jobs.add(job);
        return () => jobs.delete(job);
    }, failure => { problem = failure.reason; }, protect);
    function drain() {
        for (let i = 0; i < 10; i++) {
            for (const job of [...jobs]) {
                jobs.delete(job);
                job();
            }
            runtime.frameJobs.step(true);
        }
    }
    function makeOwner(name: string) {
        return {
            index: 1, shown: ref(false), identity: ref({ name }),
            health: ref(65), maxHealth: ref(100), revision: ref(1),
        };
    }
    const first = makeOwner("First");
    const second = makeOwner("Second");
    const slots = ref([first]);
    let frame: Frame | undefined, surface: Frame | undefined;
    let shows = 0;
    const driver = {
        slots,
        bind: (_: number, next: Frame | undefined, owner: typeof first) => {
            if (slots.value[0] === undefined || owner === slots.value[0]) frame = next;
        },
        bindSurface: (_: number, next: Frame | undefined, owner: typeof first) => {
            if (slots.value[0] === undefined || owner === slots.value[0]) surface = next;
        },
        presentSurface: (owner: typeof first) => {
            assert(owner === slots.value[0] && surface !== undefined, "Show the current owner");
            shows++;
            return true;
        },
    };
    const mounted = mountNative(parent, runtime, () => (
        <Nameplates.Root driver={driver}>
            <Nameplates.Plate>
                <Nameplates.Health />
                <Nameplates.Name />
            </Nameplates.Plate>
        </Nameplates.Root>
    ));
    assert(mounted.ok, "Mount standard parts");
    drain();
    verify(6, "First", 65);
    assert(shows === 0 && frame !== undefined && surface !== undefined, "Bound while hidden");
    first.shown.value = true;
    drain();
    first.shown.value = false;
    drain();
    first.identity.value = { name: "Reused" };
    first.health.value = 42;
    first.revision.value++;
    first.shown.value = true;
    drain();
    verify(6, "Reused", 42);
    assert(Number(shows) === 2, "Surface presented again: " + shows + " " + problem);
    slots.value = [second];
    drain();
    assert(frame !== undefined && surface !== undefined, "Replaced owner remains bound");
    first.identity.value = { name: "Stale" };
    first.health.value = 0;
    second.shown.value = true;
    drain();
    verify(11, "Second", 65);
    slots.value = [];
    drain();
    assert(frame === undefined && surface === undefined, "Empty pool releases refs");
    slots.value = [first];
    drain();
    verify(16, "Stale", 0);
    assert(problem === "" && mounted.value.dispose().ok, "Dispose restored pool");

    const missing = mountNative(parent, runtime, () => (
        <Nameplates.Root driver={driver}>
            <Nameplates.Plate><Nameplates.Cast /></Nameplates.Plate>
        </Nameplates.Root>
    ));
    drain();
    assert(missing.ok && frame === undefined && surface === undefined, "Missing source leaves stock plate available");
    assert(String(problem) === "Nameplates.Cast needs a CastSource on slot.cast", "Report the missing source");
    assert(missing.value.dispose().ok, "Dispose incomplete pool");
}
lifecycle();
