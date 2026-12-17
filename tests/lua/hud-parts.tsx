import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ownedMap, ref, type UIElement } from "@kumi/core";
import {
    UnitHealthText, UnitName, UnitPortrait, UnitPower, UnitPowerText, UnitRaidMarker, useHealthText, useUnit, useUnitPower,
} from "kumi/ui";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { bindStatusBar } from "../../wow/status-bar";
import type { FontString, StatusBar, Texture } from "../../wow/frames";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

declare function cost(this: void, run: (this: void) => void): number;
loadstring(`
function cost(run)
    for i=1,5 do run() end
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    for i=1,40 do run() end
    local delta = collectgarbage("count") - before
    collectgarbage("restart")
    return delta
end
`)();

function verify(ok: boolean, message: string) {
    if (!ok) error(message);
}

loadstring(`
Enum = { StatusBarInterpolation = { ExponentialEaseOut = 1 } }
present, player, regional, who, suffix = true, true, true, "Gol", "Denrain"
mana, cap, powerID, kind, cell = 70, 100, 0, "MANA", 3
unitReads, maxReads, typeReads, marks, names, faces = 0, 0, 0, 0, 0, 0
UnitExists = function() return present end
UnitHealth = function() return 90 end
UnitHealthMax = function() return 100 end
UnitPower = function() unitReads = unitReads + 1 return mana end
UnitPowerMax = function() maxReads = maxReads + 1 return cap end
UnitPowerType = function() typeReads = typeReads + 1 return powerID, kind, red, green, blue end
PowerBarColor = { MANA = { r = 0, g = 0, b = 1 } }
UnitIsPlayer = function() return player end
RegionalUniqueNamesEnabled = function() return regional end
UnitName = function() names = names + 1 return who, suffix end
NameUtil = {
    GetUnitFirstName = function(unit) assert(unit == "target") return first end,
    GetFullNameWithoutRealm = function(a,b) return a .. " " .. b end
}
GetRaidTargetIndex = function() marks = marks + 1 return cell end
SetPortraitTexture = function(region, unit, unmasked)
    assert(unit == "target" and unmasked == true)
    faces = faces + 1
    if failPortrait then error("portrait unavailable") end
    region:Show()
end
issecretvalue = function(value) return type(value) == "table" and value.secret == true end
`)();

const runtime = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
    protect,
);
const scope = runtime.scope();
const handlers = ownedMap<string, (this: void, event: string, token?: string) => void>();
installAppUi(
    runtime,
    scope,
    createEvents((owner, event, handler, options) => {
        verify(owner === scope && !handlers.has(event), "One subscription per event on the model scope");
        if (event === "UNIT_NAME_UPDATE" || event === "UNIT_PORTRAIT_UPDATE" || event === "UNIT_POWER_UPDATE") {
            verify(options?.unit === "target", "Filter unit events");
        }
        handlers.set(event, handler as unknown as (this: void, event: string, token?: string) => void);
        return () => {
            handlers.delete(event);
        };
    }),
    {} as Parameters<typeof installAppUi>[3],
);

function flush() {
    runtime.frameJobs.step(true);
}
function fire(event: string, token?: string) {
    handlers.get(event)!(event, token);
    flush();
}
const setup = withReactiveScope(scope, () => useUnit("target"));
if (!setup.ok) error(setup.reason);
const unit = setup.value;
verify(!handlers.has("UNIT_POWER_UPDATE") && !handlers.has("RAID_TARGET_UPDATE"), "Health-only consumer is lazy");
loadstring("assert(unitReads == 0 and marks == 0 and names == 0)")();

const view = runtime.scope();
const surname = ref(false);
const artwork = ref(0);
const showFace = ref(true);
const onFace = ref(true);
const showAmount = ref(true);
let formats = 0;
const mounted = withReactiveScope(view, () => {
    const power: UIElement = <UnitPower unit={unit} smooth className="fill" />;
    const amount: UIElement = (
        <UnitPowerText
            unit={unit}
            enabled={() => showAmount.value}
            format={(current) => {
                formats++;
                return String(current);
            }}
        />
    );
    const name: UIElement = <UnitName unit={unit} surname={() => surname.value} nativeMaxLines={1} />;
    const face: UIElement = (
        <UnitPortrait enabled={() => showFace.value} unit={unit} redrawKey={() => artwork.value} width={48} />
    );
    const mark: UIElement = <UnitRaidMarker unit={unit} enabled={() => onFace.value} />;
    const inline: UIElement = <UnitRaidMarker unit={unit} enabled={() => !onFace.value} />;
    return { power, amount, name, face, mark, inline };
});
if (!mounted.ok) error(mounted.reason);
const { power, amount, name, face, mark, inline } = mounted.value;
if (
    power.kind !== "statusbar" ||
    amount.kind !== "text" ||
    name.kind !== "text" ||
    face.kind !== "texture" ||
    mark.kind !== "texture" ||
    inline.kind !== "texture"
)
    error("Native elements only");
const resource = useUnitPower(unit);
verify(
    power.props.value === resource.power &&
        power.props.className === "fill" &&
        name.props.nativeMaxLines === 1 &&
        face.props.width === 48,
    "Props and original bindings forwarded",
);
let resourceLabel = "";
const binding = amount.props.value;
if (typeof binding !== "object") error("Reactive power label");
const observed = view.watchEffect(() => {
    const next = binding.value;
    if (typeof next !== "string") error("Power label expects a string");
    resourceLabel = next;
});
if (!observed.ok) error(observed.reason);
let value: unknown;
let max: unknown;
let smooth = false;
let text: unknown;
let portrait = false;
let faceCell: unknown;
let inlineCell: unknown;
const bar = {
    SetValue(next: unknown, interpolation?: number) {
        value = next;
        smooth = interpolation === 1;
    },
    SetMinMaxValues(_low: number, high: unknown) {
        max = high;
    },
} as unknown as StatusBar;
verify(bindStatusBar(view, bar, power.props) === undefined, "Resource mounted");
name.props.ref?.({
    SetText(next: unknown) {
        text = next;
    },
} as unknown as FontString);
face.props.ref?.({
    SetColorTexture() {
        portrait = false;
    },
    Show() {
        portrait = true;
    },
} as unknown as Texture);
function marker(assign: (this: void, value?: unknown) => void) {
    return {
        SetSpriteSheetCell(cell: unknown, x: number, y: number) {
            if (x !== 4 || y !== 4) error("Wrong native sheet");
            assign(cell);
        },
        SetShown(shown: boolean) {
            if (!shown) assign();
        },
        Hide() {
            assign();
        },
    } as unknown as Texture;
}
mark.props.ref?.(
    marker((cell) => {
        faceCell = cell;
    }),
);
inline.props.ref?.(
    marker((cell) => {
        inlineCell = cell;
    }),
);
flush();
verify(
    value === 70 && max === 100 && !smooth && portrait && text === "Gol" && faceCell === 3 && inlineCell === undefined,
    "Late view paints current owner",
);
loadstring("assert(marks == 1 and names == 1 and faces == 1) mana = 45")();
fire("UNIT_POWER_UPDATE", "target");
verify(
    resourceLabel === "45" && value === 45 && smooth && resource.powerType.value?.color !== undefined,
    "Mana update interpolates",
);
loadstring(
    "assert(maxReads == 1 and typeReads == 1 and unitReads == 2 and marks == 1 and names == 1 and faces == 1)",
)();
showAmount.value = false;
surname.value = true;
onFace.value = false;
flush();
verify(
    text === "Gol Denrain" && faceCell === undefined && inlineCell === 3,
    "Surname and marker placement change without rereading client",
);
loadstring("assert(marks == 1 and names == 1) powerID, kind, mana, cap = 1, 'RAGE', 10, 80")();
fire("UNIT_DISPLAYPOWER", "target");
verify(
    resourceLabel === "" && value === 10 && max === 80 && !smooth && resource.powerType.value?.token === "RAGE",
    "Form change snaps range",
);
loadstring("cap = 0")();
fire("UNIT_MAXPOWER", "target");
verify(value === 0 && max === 1 && !resource.hasPower.value, "Missing resource clears");
showAmount.value = true;
loadstring("cap, mana = 80, 20")();
fire("UNIT_POWER_UPDATE", "target");
verify(resource.hasPower.value && value === 20 && !smooth, "Resource returns");
verify(resourceLabel === "20", "Reenabled power label");
const beforeRestricted = formats;
loadstring("cell, mana, cap, who = {secret=true}, {secret=true}, {secret=true}, {secret=true}")();
fire("UNIT_MAXPOWER", "target");
verify(resourceLabel === "" && formats === beforeRestricted, "Restricted power bypasses the formatter");
fire("ADDON_RESTRICTION_STATE_CHANGED");
fire("UNIT_NAME_UPDATE", "target");
verify(
    typeof inlineCell === "object" && typeof value === "object" && typeof max === "object" && typeof text === "object",
    "Opaque values passed to native sinks",
);
loadstring("cell, who, first = nil, 'Gol Denrain', 'Gol'")();
fire("RAID_TARGET_UPDATE");
fire("PLAYER_REGEN_ENABLED");
surname.value = false;
flush();
verify(inlineCell === undefined && text === "Gol", "Marker removed and native first name recovered");
loadstring("failPortrait = true")();
fire("UNIT_PORTRAIT_UPDATE", "target");
verify(!portrait, "Failed portrait clears the previous owner");
loadstring("failPortrait = false")();
artwork.value++;
flush();
verify(portrait, "Custom artwork revision repaints the portrait");
showFace.value = false;
flush();
verify(!portrait, "Disabled portrait cleared");
fire("UNIT_PORTRAIT_UPDATE", "target");
artwork.value++;
flush();
verify(!portrait, "Disabled texture ignores portrait and theme changes");
showFace.value = true;
flush();
verify(portrait, "Reopening paints current portrait");
loadstring("player, who, suffix, cell, mana, cap = false, 'Wolf', 'Realm', 4, 20, 80")();
surname.value = true;
fire("PLAYER_TARGET_CHANGED");
verify(text === "Wolf" && inlineCell === 4 && !smooth, "NPC ignores realm and previous player surname");
loadstring("present = false")();
fire("PLAYER_TARGET_CHANGED");
verify(
    text === undefined && !portrait && inlineCell === undefined && !resource.hasPower.value && value === 0,
    "Target removal clears every native region",
);
view.dispose();
loadstring("present, mana = true, 30")();
fire("PLAYER_TARGET_CHANGED");
verify(resource.power.value === 30 && value === 0 && !portrait, "Store survives view disposal without stale writes");
function compare(label: string, regular: () => UIElement, fast: () => UIElement) {
    function mount(render: () => UIElement) {
        const owner = runtime.scope();
        const result = withReactiveScope(owner, render);
        if (!result.ok) error(result.reason);
        owner.dispose();
    }
    const before = cost(() => mount(regular));
    const after = cost(() => mount(fast));
    verify(after < before, label + " must reduce allocation");
    print(label + " 40 owners KiB " + before + " -> " + after);
    return after;
}
const declarative = compare("Health label", () => createElement(UnitHealthText, { unit, format: "value" as const }),
    () => <UnitHealthText unit={unit} format="value" />);
const pooled = cost(() => {
    const owner = runtime.scope();
    const result = withReactiveScope(owner, () => useHealthText({
        health: unit.health, maxHealth: unit.maxHealth, revision: unit.resetKey,
        token: () => unit.visible.value ? unit.token : undefined, mode: () => "value",
    }));
    if (!result.ok) error(result.reason);
    owner.dispose();
});
print("Health label 40 owners KiB fresh JSX " + declarative + ", existing FontString " + pooled);
compare("Power label", () => createElement(UnitPowerText, { unit }), () => <UnitPowerText unit={unit} />);
compare("Power", () => createElement(UnitPower, { unit }), () => <UnitPower unit={unit} />);
compare("Name", () => createElement(UnitName, { unit }), () => <UnitName unit={unit} />);
compare("Portrait", () => createElement(UnitPortrait, { unit }), () => <UnitPortrait unit={unit} />);
compare("Raid marker", () => createElement(UnitRaidMarker, { unit }), () => <UnitRaidMarker unit={unit} />);
scope.dispose();
verify(handlers.size === 0, "All subscriptions released");
print("HUD unit parts ok");
