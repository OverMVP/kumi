import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { ref, type StatusBarValue } from "@kumi/core";
import { useHealthText } from "kumi/ui";
import type { FontString } from "../../wow/frames";
import { statusBarValue } from "../../wow/status-bar";
import { protect } from "../../wow/protect";
declare function loadstring(this: void, code: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function verify(this: void, text: string, count: number): void;
declare const region: FontString;
loadstring(`
local label, writes = "", 0
function verify(v, n) assert(label==v and writes==n, tostring(label).."/"..writes) end
function UnitHealth() error("duplicate read") end
function AbbreviateNumbers(v) return tostring(v) end
CurveConstants = { ScaleTo100 = {} }
function UnitHealthPercent(unit) return unit == "nameplate1" and 30 or 70 end
region = { SetText=function(self, v) label=v writes=writes+1 end,
SetFormattedText=function(self, fmt, v) self:SetText(string.format(fmt,v)) end }
`)();
const runtime = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
    protect,
);
const scope = runtime.scope();
const token = ref<string | undefined>("nameplate1");
const mode = ref<"value" | "percent" | "hidden">("value");
const health = ref<StatusBarValue>(statusBarValue(40));
const maxHealth = ref<StatusBarValue>(100);
const setup = withReactiveScope(scope, () =>
    useHealthText({ health, maxHealth, token: () => token.value, mode: () => mode.value }),
);
if (!setup.ok) error(setup.reason);
setup.value(region);
verify("40", 1);
maxHealth.value = 130;
runtime.frameJobs.step(true);
verify("40", 1);
mode.value = "percent";
runtime.frameJobs.step(true);
verify("30%", 2);
token.value = "nameplate2";
runtime.frameJobs.step(true);
verify("70%", 3);
token.value = undefined;
runtime.frameJobs.step(true);
health.value = 0;
runtime.frameJobs.step(true);
verify("", 4);
scope.dispose();
