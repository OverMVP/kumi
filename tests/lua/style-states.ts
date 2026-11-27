import { prepareStyleStates, type StatePaint } from "../../src/style-states";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;

let checks = 0;
function check(condition: unknown, message: string) {
    checks++;
    if (!condition) error(message);
}

const noop = prepareStyleStates({ color: "base" }, []);
const base = noop.current();
check(base.color === "base" && !noop.needs("hover") && !noop.needs("checked"), "Without variants the base paint has no observed states");
check(noop.set("hover", true) === undefined && noop.current() === base, "Unobserved flags never replace the effective paint");

const cascade = prepareStyleStates({ color: "base", backgroundColor: "background", borderColor: "base-edge", opacity: 0.8 }, [
    { when: ["disabled"], paint: { color: "disabled", borderColor: "disabled-edge", opacity: 0.3 } },
    { when: ["hover"], paint: { color: "first-hover", backgroundColor: "hover-background", borderColor: "hover-edge", opacity: 0 } },
    { when: ["hover", "hover"], paint: { color: "last-hover" } },
    { when: ["active"], paint: { opacity: 0.5 } },
    { when: ["hover", "active"], paint: { color: "active-hover", borderColor: "active-edge", opacity: 1 } },
    { when: ["disabled", "checked"], paint: { color: "disabled-checked" } },
]);
check(cascade.needs("hover") && cascade.needs("active") && cascade.needs("checked") && cascade.needs("disabled")
    && !cascade.needs("focus"), "Observed flags are derived from variant conditions");
const hovered = cascade.set("hover", true);
check(hovered?.color === "last-hover" && hovered.backgroundColor === "hover-background" && hovered.borderColor === "hover-edge" && hovered.opacity === 0,
    "A later equally-specific variant overrides only the fields it declares and zero opacity is preserved");
check(cascade.set("hover", true) === undefined && cascade.current() === hovered, "Duplicate events reuse the effective snapshot");
const disabled = cascade.set("disabled", true);
check(disabled?.color === "disabled" && disabled.opacity === 0.3 && disabled.backgroundColor === "hover-background"
    && disabled.borderColor === "disabled-edge",
    "Disabled wins an equal condition count over a later non-disabled variant, even with duplicate conditions");
const active = cascade.set("active", true);
check(active?.color === "active-hover" && active.opacity === 1 && active.backgroundColor === "hover-background" && active.borderColor === "active-edge",
    "A more specific combination beats disabled with fewer conditions");
const checked = cascade.set("checked", true);
check(checked?.color === "disabled-checked" && checked.opacity === 1,
    "Disabled wins an equal combined specificity and leaves properties it does not paint alone");
check(cascade.set("checked", false) === active, "Removing a flag reuses its previous combined paint");
check(cascade.set("active", false) === disabled && cascade.set("disabled", false) === hovered,
    "Removing active and disabled restores the matching lower-priority variants");
check(cascade.set("hover", false)?.backgroundColor === "background" && cascade.current().opacity === 0.8 && cascade.current().borderColor === "base-edge",
    "Removing the last flag restores base paint");

const bare: StatePaint = { opacity: 1 };
const leaves = prepareStyleStates(bare, [{ when: ["focus"], paint: {
    color: "focus", backgroundColor: "active", borderColor: "focus-edge", opacity: 0, backgroundImage: { atlas: "focus-art" },
} }]);
const focus = leaves.set("focus", true);
check(focus?.color === "focus" && focus.backgroundColor === "active" && focus.borderColor === "focus-edge" && focus.opacity === 0
    && focus.backgroundImage !== undefined && "atlas" in focus.backgroundImage && focus.backgroundImage.atlas === "focus-art",
"Focus can supply every paint leaf");
const cleared = leaves.set("focus", false);
check(cleared?.opacity === 1 && cleared.color === undefined && cleared.backgroundColor === undefined && cleared.borderColor === undefined
    && cleared.backgroundImage === undefined
    && Object.keys(cleared).join(",") === "opacity", "Reset removes optional leaves from the Lua table");
check(leaves.set("focus", true) === focus && leaves.set("focus", false) === cleared, "Repeated flag transitions reuse the same paint tables");

const same = prepareStyleStates({ color: "base" }, [
    { when: [], paint: { backgroundColor: "always" } },
    { when: ["hover"], paint: { color: "base" } },
    { when: ["active", "hover"], paint: { color: "combination" } },
]);
const always = same.current();
check(always.backgroundColor === "always" && same.set("hover", true) === undefined,
    "An unconditional variant applies initially and a flag with no paint change yields no update");
check(same.set("active", true)?.color === "combination", "A paint-neutral flag still participates in later combinations");
check(same.set("hover", false) === always && same.set("active", false) === undefined,
    "Clearing a flag that participated in a combination restores the unconditional paint once");

const images = prepareStyleStates({}, [
    { when: ["hover"], paint: { backgroundImage: { path: "Fixture.blp" } } },
    { when: ["focus"], paint: { backgroundImage: { path: "Fixture.blp" } } },
    { when: ["active"], paint: { backgroundImage: { atlas: "Fixture.blp" } } },
]);
const path = images.set("hover", true);
check(path?.backgroundImage !== undefined && "path" in path.backgroundImage
    && images.set("focus", true) === undefined && images.set("hover", false) === undefined && images.current() === path,
"Equal image assets share one cached paint across flag combinations");
images.set("focus", false);
const atlas = images.set("active", true);
check(atlas?.backgroundImage !== undefined && "atlas" in atlas.backgroundImage && atlas !== path,
    "A texture path and an atlas name are distinct paint leaves even when their strings match");

let allocation = 0;
let reused = 0;
collectgarbage("collect");
collectgarbage("stop");
try {
    leaves.set("focus", true);
    leaves.set("focus", false);
    const before = collectgarbage("count");
    for (let update = 0; update < 1024; update++) {
        if (leaves.set("focus", true) === focus) reused++;
        if (leaves.set("focus", false) === cleared) reused++;
    }
    allocation = collectgarbage("count") - before;
} finally {
    collectgarbage("restart");
}
check(reused === 2048 && allocation === 0, "Warmed flag transitions reuse paint without Lua allocations: reused=" + reused + " kb=" + allocation);

print("style states: " + String(checks) + " checks passed");
