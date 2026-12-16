import { createRuntime } from "../../src/runtime";
import { createElement, ref, type UIElement } from "@kumi/core";
import type { FrameParent } from "../../wow/frames";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function assert(this: void, ok: boolean, message: string): asserts ok;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function sample(this: void, run: () => void): number;
declare function verify(this: void, regions: number, text: string, icon: number, alpha: number): void;
declare function resetRegions(this: void): void;
declare const parent: FrameParent;

// The SDK mounts and binds real views. Only the game regions are stand-ins.
loadstring(`
local methods, count, label, icon, alpha = {}, 0
local mt = {__index = methods}
local function noop() end
parent = setmetatable({kind="Frame"}, mt)
function CreateFrame(kind)
    count = count + 1
    return setmetatable({kind=kind}, mt)
end
function methods:GetObjectType() return self.kind end
function methods:CreateFontString() return CreateFrame("FontString") end
function methods:CreateTexture() return CreateFrame("Texture") end
function methods:SetText(v) label=v end
function methods:SetTexture(v) icon=v end
function methods:SetAlpha(v) alpha=v end
function methods:GetWidth() return 146 end
function methods:GetHeight() return 30 end
function methods:IsShown() return true end
for _,k in ipairs({"SetPoint","ClearAllPoints","SetAllPoints","SetSize","SetWidth","SetHeight","Hide","Show",
    "Clear","EnableMouse","SetStatusBarTexture","SetMinMaxValues","SetValue","SetFontObject","SetJustifyH","SetJustifyV",
    "SetTextColor","SetDrawLayer","SetScript","SetShown","SetWordWrap","SetMaxLines","SetParent"}) do
    methods[k]=noop
end
function sample(run)
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    run()
    local delta = collectgarbage("count") - before
    collectgarbage("restart")
    return delta
end
function verify(regions, text, texture, opacity)
    assert(count==regions, "region count: "..count.." expected "..regions)
    assert(label==text, "text: "..tostring(label))
    if texture>0 then assert(icon==texture, "icon: "..tostring(icon)) end
    if opacity>0 then assert(alpha==opacity, "alpha: "..tostring(alpha)) end
end
function resetRegions() count,label,icon,alpha=0,nil,nil,nil end
`)();

function exercise(kind: "party" | "raid" | "plate" | "action" | "settings", size: number, fast: boolean) {
    resetRegions();
    const runtime = createRuntime(() => () => {}, f => { throw new Error(f.reason); }, protect);
    const actions = kind === "action";
    const settings = kind === "settings";
    const alternate = ref(false);
    const first = ref("Gol");
    const second = ref("Kalo");
    const source = ref(123);
    const bar = ref(80);
    const release: (() => void)[] = [];
    let refs = 0;
    function attach(region: unknown) { refs += region === undefined ? -1 : 1; }
    function row(i: number): UIElement {
        const a = i === 0 ? first : ref("Other");
        const b = i === 0 ? second : ref("Other");
        const swapped = i === 0 ? alternate : ref(false);
        const label = fast ? <span value={swapped.value ? b.value : a.value} ref={attach} />
            : createElement("span", { value: () => swapped.value ? b.value : a.value, ref: attach });
        if (settings) return fast ? <div opacity={swapped.value ? 0.5 : 1}>{label}</div>
            : createElement("div", { opacity: () => swapped.value ? 0.5 : 1 }, label);
        if (actions) {
            const src = i === 0 ? source : ref(123);
            const image = fast ? <texture src={src} width={32} height={32} />
                : createElement("texture", { src, width: 32, height: 32 });
            const timer = fast ? <cooldown width={32} height={32} />
                : createElement("cooldown", { width: 32, height: 32 });
            return <div>{image}{timer}{label}</div>;
        }
        const value = i === 0 ? bar : ref(80);
        const meter = fast ? <statusbar min={0} max={100} value={value} />
            : createElement("statusbar", { min: 0, max: 100, value });
        return <div>{meter}{label}</div>;
    }
    const mount = sample(() => {
        for (let i = size - 1; i >= 0; i--) {
            const mounted = mountNative(parent, runtime, () => row(i));
            if (!mounted.ok) throw new Error(mounted.reason);
            const view = mounted.value;
            release.push(() => assert(view.dispose().ok, "Dispose view"));
        }
    });
    const regions = size * (settings ? 2 : actions ? 4 : 3);
    assert(refs === size, "One text reference per row");
    verify(regions, "Gol", actions ? 123 : 0, settings ? 1 : 0);
    const update = sample(() => {
        first.value = "Updated";
        if (actions) source.value = 456;
        else if (!settings) bar.value = 90;
        runtime.frameJobs.step(true);
    });
    verify(regions, "Updated", actions ? 456 : 0, settings ? 1 : 0);
    const reuse = sample(() => { alternate.value = true; runtime.frameJobs.step(true); });
    verify(regions, "Kalo", actions ? 456 : 0, settings ? 0.5 : 0);
    first.value = "Stale";
    runtime.frameJobs.step(true);
    const idle = sample(() => { runtime.frameJobs.step(true); });
    verify(regions, "Kalo", actions ? 456 : 0, settings ? 0.5 : 0);
    const dispose = sample(() => { for (const stop of release) stop(); });
    second.value = "Gone";
    runtime.frameJobs.step(true);
    assert(Number(refs) === 0, "Release every text reference");
    verify(regions, "Kalo", actions ? 456 : 0, 0);
    print(kind + (fast ? " JSX " : " generic ") + regions + " regions, mount/update/reuse/idle/dispose KiB " +
        mount + "/" + update + "/" + reuse + "/" + idle + "/" + dispose);
}
function compare(kind: Parameters<typeof exercise>[0], count: number) {
    exercise(kind, count, false);
    exercise(kind, count, true);
}
compare("party", 5);
compare("raid", 40);
compare("plate", 20);
compare("action", 96);
compare("settings", 150);
