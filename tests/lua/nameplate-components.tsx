import { createElement, type Element, type UIElement } from "../../src/elements";
import { ref } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import { ok } from "../../src/result";
import { Nameplates, type AuraListProps, type NameplatePartSources } from "@kumi/ui";
import type { Frame, FontString } from "../../wow/frames";
import { protect } from "../../wow/protect";

declare function assert(this: void, value: unknown, reason: string): asserts value;
declare function print(this: void, message: string): void;

const jobs = new Set<() => void>();
function flush() {
    while (jobs.size > 0) {
        const job = [...jobs][0];
        jobs.delete(job);
        job();
    }
}
const runtime = createRuntime((_, job) => {
    jobs.add(job);
    return () => jobs.delete(job);
}, failure => { throw new Error(failure.reason); }, protect);
const scope = runtime.scope();
const slotShown = ref(true);
const slot = {
    index: 1, shown: slotShown, identity: ref({ name: "First" }),
    health: ref(50), maxHealth: ref(100), revision: ref(1),
    cast: { display: ref(undefined) },
    auras: { bind: () => {}, suspended: ref(false) } as unknown as AuraListProps["source"],
} satisfies NameplatePartSources & { index: number; shown: typeof slotShown };
const slots = ref([slot]);
let carriers = 0, surfaces = 0, presented = 0;
const driver = {
    slots,
    bind: (index: number, frame: Frame | undefined, owner: typeof slot) => {
        assert(owner === slot && index === owner.index, "Carrier owner");
        carriers += frame === undefined ? -1 : 1;
    },
    bindSurface: (index: number, frame: Frame | undefined, owner: typeof slot) => {
        assert(owner === slot && index === owner.index, "Surface owner");
        surfaces += frame === undefined ? -1 : 1;
    },
    presentSurface: (owner: typeof slot) => { assert(owner === slot, "Paint owner"); presented++; return true; },
};

function mount(root: UIElement) {
    const list = root.children[0] as Element<"keyedList">;
    assert(list.kind === "keyedList", "Expected a slot list");
    let plate: Element<"frame"> | undefined;
    const failure = list.props.mount(scope, {
        mount: (node, row) => {
            const surface = node.children[0];
            assert(node.kind === "frame" && surface.kind === "frame", "A carrier wraps a visible surface");
            plate = surface;
            node.props.ref?.({} as Frame);
            surface.props.ref?.({} as Frame);
            surface.props.onShow?.();
            row.onDispose(() => { surface.props.ref?.(undefined); node.props.ref?.(undefined); });
            return ok(node.key);
        },
        order: () => {},
    });
    if (failure !== undefined) throw new Error(failure.reason);
    if (plate === undefined) throw new Error("Missing mounted plate");
    return plate;
}

const plate = mount(
    <Nameplates.Root driver={driver}>
        <Nameplates.Plate>
            <Nameplates.Health />
            <Nameplates.Name />
            <Nameplates.Cast />
            <Nameplates.Auras />
        </Nameplates.Plate>
    </Nameplates.Root>,
);
const [bar, name, cast, auras] = plate.children;
assert(bar.kind === "statusbar" && name.kind === "text" && cast.kind === "statusbar" && auras.kind === "frame", "Parts in JSX order");
assert(auras.props.ref !== undefined && cast.props.shown !== undefined, "Aura and cast bindings");
let painted = "";
name.props.ref?.({ SetText(value: string) { painted = value; } } as unknown as FontString);
assert(painted === "First", "Initial name");
slot.identity.value = { name: "Second" };
slot.revision.value++;
slot.health.value = 25;
flush();
assert(String(painted) === "Second" && presented === 1, "Reuse updates the label without remounting");
let shows = 0, refs = 0;
const skip = true;
const custom = mount(
    <Nameplates.Root driver={driver}>
        <Nameplates.Plate render={(owner: typeof slot, children) =>
            <div shown={owner.shown} ref={f => { refs += f === undefined ? -1 : 1; }} onShow={() => { shows++; }}>
                {children}
            </div>}>
            {skip ? undefined : <Nameplates.Auras />}
            <Nameplates.Custom render={(owner: typeof slot) => <span value={String(owner.index)} />} />
        </Nameplates.Plate>
    </Nameplates.Root>,
);
assert(custom.children.length === 1 && shows === 1 && refs === 1 && carriers === 2 && surfaces === 2, "Custom callbacks and optional parts");
assert(scope.dispose().ok && Number(carriers) === 0 && Number(surfaces) === 0 && Number(refs) === 0, "Both owners released");
slot.identity.value = { name: "Third" };
flush();
assert(String(painted) === "Second", "Disposed plate no longer repaints");
print("nameplate-components ok");
