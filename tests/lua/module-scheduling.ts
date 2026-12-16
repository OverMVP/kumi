import { createModuleContainer } from "../../src/module";
import { createRuntime } from "../../src/runtime";
import { createElement, currentScope, defineScheduling, Module, ModuleType, ok, scheduleStore, type Lifetime } from "@kumi/core";
import { defineStore } from "@kumi/state";
import { installModuleUi } from "../../src/module-ui";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

const hud = defineScheduling({ raid: { work: { health: { maxItems: 6 } } } });
let opens = 0;
const useRaid = defineStore("raid", () => {
    opens++;
    const owner = currentScope()!.fork();
    return { policy: () => owner.scheduling };
});
const usePreview = defineStore("preview", () => {
    const owner = currentScope()!;
    const raid = useRaid();
    return { policy: () => owner.scheduling, combat: raid.policy };
});
const useSettings = defineStore("settings", () => {
    const owner = currentScope()!;
    return { policy: () => owner.scheduling };
});

@Module({
    id: "raid", providers: [], stores: [useSettings, usePreview, useRaid],
    scheduling: { stores: [scheduleStore(useRaid, hud.raid)] }, exports: {},
})
class Raid extends ModuleType {}

function Cell() { return createElement("frame", {}); }
function restore() { return ok(undefined); }
@Module({
    id: "raidHud", feature: true, providers: [], views: [Cell], scheduling: hud.raid,
    replaces: [{ disable: restore, restore }], exports: {},
})
class RaidHud extends ModuleType {}

let mounts = 0;
let active = 0;
function mount(owner: Lifetime) {
    if (owner.scheduling !== useRaid().policy() || owner.fork().scheduling !== hud.raid) error("HUD policy lost");
    mounts++;
    active++;
    owner.onDispose(() => { active--; });
    return ok(undefined);
}
installModuleUi((_id, _ui, owner) => mount(owner));
const runtime = createRuntime(() => () => {});
const root = runtime.scope();
const modules = createModuleContainer(undefined, { forkScope: root.fork });
const open = modules.resolve(Raid);
if (!open.ok) error(open.reason);
if (useSettings().policy() || usePreview().policy() || usePreview().combat() !== hud.raid) error("Preview inherited combat policy");
function toggle(enabled: boolean) {
    const result = modules.setFeatureEnabled(RaidHud, enabled);
    if (!result.ok) error(result.reason);
    if (active !== (enabled ? 1 : 0)) error("Wrong number of active HUDs");
}
toggle(true);
toggle(false);
toggle(true);
if (opens !== 1 || mounts !== 2 || root.scheduling !== undefined) error("Reopening the HUD leaked a scope");
root.dispose();
if (active !== 0) error("HUD survived its scope");
installModuleUi(undefined);
// A protected HUD runs a child scheduler inside a single parent job. The child shares the remaining time.
let now = 0;
const parent = createRuntime(() => () => {}, undefined, undefined, {
    driver: { start: () => () => {}, nowMs: () => now, inCombat: () => true },
});
const view = createRuntime(() => () => {}, undefined, undefined, {
    scheduling: hud.raid,
    driver: { start: () => () => {}, nowMs: () => now, remainingMs: parent.frameJobs.remainingMs },
});
let remaining = 0;
let rendered = 0;
view.frameJobs.queue("bar", () => { now += 0.75; rendered++; });
parent.frameJobs.queue("raid", () => {
    now += 0.25;
    view.frameJobs.step();
    remaining = parent.frameJobs.remainingMs();
});
parent.frameJobs.step();
if (remaining !== 1 || rendered !== 1 || view.scope().scheduling !== hud.raid) error("Nested paint charged twice");
print("Module scheduling: isolated preview, imported store, shared HUD, activation and disposal passed");
