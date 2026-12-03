import { createRuntime } from "../../src/runtime";
import type { Frame } from "../../wow/frames";
import { createFrameTicker } from "../../wow/frame-ticker";

declare function assert(this: void, condition: unknown, description?: string): asserts condition;

type Update = (this: void, frame: Frame, elapsed: number) => void;

let script: Update | undefined;
const native = {
    GetScript(this: object, _name: "OnUpdate") { return script; },
    SetScript(this: object, _name: "OnUpdate", next?: Update) { script = next; },
};
const frame = native as unknown as Frame;
const scope = createRuntime(() => () => {}).scope();
let sum = 0;
const installed = createFrameTicker(frame, scope, (_, elapsed) => { sum += elapsed; });
assert(installed.ok);
const ticker = installed.value;
assert(ticker.setActive(true).ok && script !== undefined);
function advance() { script?.(frame, 1); }
advance();
assert(sum === 1);
const saved = script;
const foreign: Update = (owner, delay) => saved(owner, delay);
native.SetScript("OnUpdate", foreign);
assert(!ticker.setActive(true).ok, "repeated start detects a foreign writer");
advance();
assert(Number(sum) === 1, "an old callback stops after losing ownership");
assert(ticker.setActive(false).ok && script === foreign);
native.SetScript("OnUpdate");
assert(ticker.setActive(true).ok);
advance();
assert(Number(sum) === 2);
assert(scope.dispose().ok && script === undefined && !ticker.setActive(true).ok,
    "disposing the scope removes the owned driver");
