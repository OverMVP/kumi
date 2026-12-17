import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ownedMap, ref, type StatusBarValue, type UIElement } from "@kumi/core";
import { UnitHealth, UnitHealthText, useUnit, useUnitHealth } from "kumi/ui";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { CustomHealth } from "../../examples/UnitHealth";
import { bindStatusBar, statusBarValue } from "../../wow/status-bar";
import type { FontString, StatusBar } from "../../wow/frames";
import { protect } from "../../wow/protect";

declare function assert(this: void, value: boolean, reason: string): asserts value;
declare function print(this: void, label: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
loadstring("Enum = { StatusBarInterpolation = { ExponentialEaseOut = 1 } }")();

function exercise(kind: "raw" | "component" | "custom") {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const unit = {
        health: ref<StatusBarValue>(statusBarValue(84)),
        maxHealth: ref<StatusBarValue>(statusBarValue(100)),
        resetKey: ref(1),
    };
    const node: UIElement =
        kind === "component" ? (
            <UnitHealth unit={unit} smooth />
        ) : kind === "custom" ? (
            <CustomHealth unit={unit} smooth />
        ) : (
            <statusbar min={0} max={unit.maxHealth} value={unit.health} resetKey={unit.resetKey} smooth />
        );
    assert(node.kind === "statusbar" && node.children.length === 0, "One statusbar with no wrapper");
    const props = node.props;
    assert(
        props.value === unit.health && props.max === unit.maxHealth && props.resetKey === unit.resetKey,
        "Direct bindings",
    );
    let vertical = false;
    let ranges = 0;
    let writes = 0;
    let latest = 0;
    let interpolated = false;
    const bar = {
        SetOrientation(direction: string) {
            vertical = direction === "VERTICAL";
        },
        SetMinMaxValues() {
            ranges++;
        },
        SetValue(value: number, motion?: number) {
            writes++;
            latest = value;
            interpolated = motion === 1;
        },
    } as unknown as StatusBar;
    const verify = (count: number, value: number, motion: boolean) => {
        assert(
            writes === count && latest === value && interpolated === motion,
            "Expected native writes and interpolation",
        );
    };
    assert(bindStatusBar(scope, bar, props) === undefined, "Native binding succeeds");
    verify(1, 84, false);
    assert(vertical === (kind === "custom"), "Custom presentation can override the native orientation");
    unit.health.value = statusBarValue(63);
    unit.health.value = statusBarValue(45);
    runtime.frameJobs.step(true);
    verify(2, 45, true);
    assert(ranges === 1, "Health alone leaves the range untouched");
    unit.resetKey.value++;
    runtime.frameJobs.step(true);
    verify(3, 45, false);
    scope.dispose();
    unit.health.value = 20;
    runtime.frameJobs.step(true);
    verify(3, 45, false);
}

exercise("raw");
exercise("component");
exercise("custom");
loadstring(`
UnitExists = function() return present end
UnitHealth = function() return hp end
UnitHealthMax = function() return 100 end
`)();

function exerciseOwner(token: string, event: string, payload?: string) {
    loadstring("present, hp = false, 0")();
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const handlers = ownedMap<string, (this: void, name: string, unit?: string) => void>();
    installAppUi(
        runtime,
        scope,
        createEvents((_owner, name, handler, options) => {
            if (name === event) assert(options?.unit === payload, "Native owner filter");
            handlers.set(name, handler as unknown as (this: void, name: string, unit?: string) => void);
            return () => {
                handlers.delete(name);
            };
        }),
        {} as Parameters<typeof installAppUi>[3],
    );
    const setup = withReactiveScope(scope, () => {
        const unit = token === "pet" ? useUnitHealth(token) : useUnit(token);
        const text: UIElement = <UnitHealthText unit={unit} format="value" className="hp" />;
        return { unit, text };
    });
    if (!setup.ok) throw new Error(setup.reason);
    const { unit, text } = setup.value;
    assert(
        text.kind === "text" && text.props.className === "hp" && text.children.length === 0,
        "One styled FontString",
    );
    assert(!unit.visible.value, "Owner absent at mount");
    const notify = handlers.get(event)!;
    assert(notify !== undefined, "Missing owner subscription for " + token);
    loadstring("present, hp = true, 44")();
    notify(event, payload);
    const initialHealth = unit.health.value;
    assert(unit.visible.value && initialHealth === 44, "Owner event refreshes the sample");
    if (event === "GROUP_ROSTER_UPDATE") {
        const revision = unit.resetKey.value;
        notify(event);
        assert(unit.resetKey.value === revision, "Same member retains its interpolation");
        loadstring('hp = 72; occupant = "Player-B"')();
        notify(event);
        assert(unit.health.value === 72 && unit.resetKey.value !== revision, "Replacement occupant gets a fresh reading");
        loadstring('occupant = nil')();
    }
    loadstring("present = false")();
    notify(event, payload);
    assert(!unit.visible.value && unit.maxHealth.value === 1, "Owner removal clears the sample");
    scope.dispose();
    loadstring("present = true")();
    notify(event, payload);
    assert(!unit.visible.value && handlers.size === 0, "Disposed callback stays inactive");
}

loadstring('UnitGUID = function() return present and (occupant or "Player-A") or nil end')();
exerciseOwner("party1", "GROUP_ROSTER_UPDATE");
exerciseOwner("raid40", "GROUP_ROSTER_UPDATE");
exerciseOwner("focus", "PLAYER_FOCUS_CHANGED");
exerciseOwner("pet", "UNIT_PET", "player");
exerciseOwner("boss1", "INSTANCE_ENCOUNTER_ENGAGE_UNIT");

declare const percentLabel: FontString;
loadstring(`
CurveConstants = { ScaleTo100 = {} }
function UnitHealthPercent() return ownerPercent or 75 end
percentLabel = {
    SetText = function(self, text) self.text = text end,
    SetFormattedText = function(self, fmt, value)
        if not available then error("native percent write rejected") end
        self.text = string.format(fmt, value)
    end
}
`)();
function exerciseLabelErrors() {
    let failures = 0;
    const runtime = createRuntime(
        () => () => {},
        (failure) => {
            assert(failure.reason.includes("native percent write rejected"), "Preserve the native error reason");
            failures++;
        },
        protect,
    );
    const scope = runtime.scope();
    const unit = { token: "target", health: ref(70), maxHealth: ref(100), visible: ref(true), resetKey: ref(0) };
    const enabled = ref(true);
    const setup = withReactiveScope(scope, (): UIElement =>
        <UnitHealthText unit={unit} format="percent" enabled={() => enabled.value} />);
    if (!setup.ok) throw new Error(setup.reason);
    const label = setup.value;
    if (label.kind !== "text") throw new Error("Expected a native label");
    label.props.ref?.(percentLabel);
    function check(expected: number) {
        runtime.frameJobs.step(true);
        runtime.frameJobs.step(true);
        assert(failures === expected, "Report each failed native write exactly once to the owner");
    }
    check(1);
    loadstring('assert(percentLabel.text == "") available = true')();
    unit.health.value = 75;
    check(1);
    loadstring('assert(percentLabel.text == "75%") ownerPercent = 50')();
    unit.resetKey.value++;
    check(1);
    loadstring('assert(percentLabel.text == "50%")')();
    enabled.value = false;
    check(1);
    unit.health.value = 76;
    check(1);
    loadstring('assert(percentLabel.text == "") ownerPercent = 51')();
    enabled.value = true;
    check(1);
    loadstring('assert(percentLabel.text == "51%") available = false')();
    unit.health.value = 80;
    check(2);
    loadstring('assert(percentLabel.text == "")')();
    scope.dispose();
}
exerciseLabelErrors();
print("HUD health bindings ok");
