import { ownedArray } from "../../src/owned-collections";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, chunk: string): (this: void) => void;
declare function measure(this: void, name: string, run: (this: void) => unknown): void;

const trim = ["NineSlice"] as const;
const preset = { frameArt: trim, tooltip: true } as const;
const top = { root: "GlobalTip", ...preset };
if (top.frameArt !== trim || !top.tooltip) error("Module field identity");

function batch() {
    const shared = { frameArt: trim, tooltip: true } as const;
    return [
        { root: "GameTooltip", ...shared },
        { root: "ShoppingTooltip1", ...shared },
        { root: "ShoppingTooltip2", ...shared },
        { root: "ItemRefTooltip", ...shared },
        { root: "ItemRefShoppingTooltip1", ...shared },
        { root: "ItemRefShoppingTooltip2", ...shared },
    ];
}
const hotPreset = { frameArt: trim, tooltip: true } as const;
function fromModule() {
    return [
        { root: "GameTooltip", ...hotPreset },
        { root: "ShoppingTooltip1", ...hotPreset },
        { root: "ShoppingTooltip2", ...hotPreset },
        { root: "ItemRefTooltip", ...hotPreset },
        { root: "ItemRefShoppingTooltip1", ...hotPreset },
        { root: "ItemRefShoppingTooltip2", ...hotPreset },
    ];
}
const manualPreset = { frameArt: trim, tooltip: true } as const;
function fields() {
    return [
        { root: "GameTooltip", frameArt: manualPreset.frameArt, tooltip: manualPreset.tooltip },
        { root: "ShoppingTooltip1", frameArt: manualPreset.frameArt, tooltip: manualPreset.tooltip },
        { root: "ShoppingTooltip2", frameArt: manualPreset.frameArt, tooltip: manualPreset.tooltip },
        { root: "ItemRefTooltip", frameArt: manualPreset.frameArt, tooltip: manualPreset.tooltip },
        { root: "ItemRefShoppingTooltip1", frameArt: manualPreset.frameArt, tooltip: manualPreset.tooltip },
        { root: "ItemRefShoppingTooltip2", frameArt: manualPreset.frameArt, tooltip: manualPreset.tooltip },
    ];
}
function direct() {
    return [
        { root: "GameTooltip", frameArt: trim, tooltip: true },
        { root: "ShoppingTooltip1", frameArt: trim, tooltip: true },
        { root: "ShoppingTooltip2", frameArt: trim, tooltip: true },
        { root: "ItemRefTooltip", frameArt: trim, tooltip: true },
        { root: "ItemRefShoppingTooltip1", frameArt: trim, tooltip: true },
        { root: "ItemRefShoppingTooltip2", frameArt: trim, tooltip: true },
    ];
}

const a = ownedArray(batch());
const b = ownedArray(batch());
a[0].root = "Updated";
if (a[1].root !== "ShoppingTooltip1" || b[0].root !== "GameTooltip" || a[0].frameArt !== b[0].frameArt)
    error("Results need independent identity and the original nested array");

function mutable() {
    const values = { count: 1 };
    const first = { ...values };
    values.count++;
    const second = { ...values };
    return first.count + second.count;
}
if (mutable() !== 3) error("Read mutated records at the spread site");
let counter = 0;
function effect() {
    const spec = { key: ++counter };
    return [{ ...spec }, { ...spec }];
}
effect();
if (counter !== 1) error("Evaluate initializers exactly once");
const flags = { flag: true };
const override = { ...flags, flag: false };
if (override.flag) error("Later fields win");

loadstring(`
    local template = { frameArt = {"NineSlice"}, tooltip = true }
    local keys = { "GameTooltip", "ShoppingTooltip1", "ShoppingTooltip2", "ItemRefTooltip", "ItemRefShoppingTooltip1", "ItemRefShoppingTooltip2" }
    local function byLoop()
        local result = {}
        for i = 1, 6 do
            local row = { root = keys[i] }
            for key, value in pairs(template) do row[key] = value end
            result[i] = row
        end
        return result
    end
    local function readOnly()
        local art, tooltip
        for i = 1, 6 do art, tooltip = template.frameArt, template.tooltip end
        return art, tooltip
    end
    function measure(name, run)
        for i = 1, 200 do run() end
        local times, memory = {}, {}
        for round = 1, 7 do
            collectgarbage("collect")
            collectgarbage("stop")
            local before, start = collectgarbage("count"), os.clock()
            for i = 1, 10000 do run() end
            local elapsed, after = os.clock() - start, collectgarbage("count")
            collectgarbage("restart")
            times[round], memory[round] = elapsed * 1000, (after - before) * 1024 / 10000
        end
        table.sort(times)
        table.sort(memory)
        print(string.format("%s: 10000 x 6, median of 7: %.3f ms, %.1f bytes/batch", name, times[4], memory[4]))
    end
    measure("read only, no rows", readOnly)
    measure("manual pairs", byLoop)
`)();
measure("spread", batch);
measure("module preset", fromModule);
measure("manual reads", fields);
measure("direct", direct);
