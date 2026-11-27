import { createElement, type Result } from "../../src";
import type { UIElement } from "../../src/elements";
import { solveFlex, type FlexNode, type FlexStyle } from "../../src/flex-layout";
import type { FrameDriver, FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import type { FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare const os: { clock(this: void): number };
declare const string: { format(this: void, pattern: string, value: number): string };

const rows = 20;
const columns = 9;
const nodeCount = 1 + rows * (1 + columns);
const rounds = 20;
const burstSize = 15;

interface LayoutNode {
    style: FlexStyle;
    children?: LayoutNode[];
    fullWidth?: true;
}

function sampleTree(): LayoutNode {
    const children: LayoutNode[] = [];
    for (let row = 0; row < rows; row++) {
        const cells: LayoutNode[] = [];
        for (let column = 0; column < columns; column++) {
            cells.push({ style: { width: 24 + column, height: 8, flexGrow: 1, minWidth: 12 } });
        }
        children.push({ style: { height: 12, gap: 2, alignItems: "center" }, children: cells });
    }
    return { style: { flexDirection: "column", gap: 2, padding: 4 }, children, fullWidth: true };
}

function view(node: LayoutNode): UIElement {
    const children = node.children?.map(child => view(child)) ?? [];
    const style = node.children === undefined ? node.style : { ...node.style, display: "flex" as const };
    return createElement("div", { style, fullWidth: node.fullWidth }, ...children);
}

interface Counts {
    nodes: number;
    points: number;
    sizes: number;
    dimensionWrites: number;
    clears: number;
    queueCalls: number;
    jobs: number;
    layoutJobs: number;
}

type Resize = (this: void, frame: FixtureFrame, width: number, height: number) => void;

class FixtureFrame {
    private resized?: Resize;
    private width = 0;
    private height = 0;
    private shown = true;

    constructor(private readonly counts?: Counts, private readonly parent?: FixtureFrame) {}

    GetObjectType() { return "Frame"; }
    GetParent() { return this.parent; }
    IsForbidden() { return false; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> { return $multi(false, false); }
    HasScript() { return true; }
    HookScript(name: string, handler: Resize) { if (name === "OnSizeChanged") this.resized = handler; }
    // Mounted views subscribe to display metrics through a shared event frame.
    private readonly events = new Set<string>();
    IsEventRegistered(event: string) { return this.events.has(event); }
    RegisterEvent(event: string) { this.events.add(event); return true; }
    RegisterUnitEvent(event: string) { this.events.add(event); return true; }
    UnregisterEvent(event: string) { return this.events.delete(event); }
    SetScript() {}
    SetShown(shown: boolean) { this.shown = shown; }
    IsShown() { return this.shown; }
    Hide() { this.shown = false; }
    GetEffectiveScale() { return 1; }
    GetSize(): LuaMultiReturn<[number, number]> { return $multi(this.width, this.height); }

    ClearAllPoints() { if (this.counts !== undefined) this.counts.clears++; }
    SetPoint() { if (this.counts !== undefined) this.counts.points++; }

    private resize(width: number, height: number) {
        if (width === this.width && height === this.height) return;
        this.width = width;
        this.height = height;
        this.resized?.(this, width, height);
    }

    SetSize(width: number, height: number) {
        if (this.counts !== undefined) this.counts.sizes++;
        this.resize(width, height);
    }
    SetWidth(width: number) {
        if (this.counts !== undefined) this.counts.dimensionWrites++;
        this.resize(width, this.height);
    }
    SetHeight(height: number) {
        if (this.counts !== undefined) this.counts.dimensionWrites++;
        this.resize(this.width, height);
    }
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name: string | undefined, parent: FixtureFrame): FixtureFrame;
    InCombatLockdown(this: void): boolean;
    GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]>;
};

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

function format(ms: number): string {
    return string.format("%.3f", ms);
}

function measureNative(tree: LayoutNode) {
    const counts: Counts = { nodes: 0, points: 0, sizes: 0, dimensionWrites: 0, clears: 0, queueCalls: 0, jobs: 0, layoutJobs: 0 };
    const parent = new FixtureFrame();
    let width = 480, height = 360;
    parent.SetSize(width, height);
    native.CreateFrame = (_kind, _name, owner) => {
        // Event frames have no parent. Count only the frames of the mounted tree.
        if (owner !== undefined) counts.nodes++;
        return new FixtureFrame(counts, owner);
    };
    native.InCombatLockdown = () => false;
    native.GetPhysicalScreenSize = () => $multi(1024, 768);

    let now = 0;
    let pending: FrameStep | undefined;
    const driver: FrameDriver = {
        nowMs: () => now,
        start(step) {
            pending = step;
            return () => { if (pending === step) pending = undefined; };
        },
    };
    const failures: string[] = [];
    const runtime = createRuntime(() => () => {}, failure => { failures.push(failure.reason); }, protect, { driver });

    // Count attempted enqueues separately from callbacks that actually run after coalescing.
    const scheduler = runtime.frameJobs;
    const queue = scheduler.queue;
    scheduler.queue = (key, run, options) => {
        counts.queueCalls++;
        queue(key, () => {
            counts.jobs++;
            if (options?.label === "Native layout") counts.layoutJobs++;
            return run();
        }, options);
    };

    function drain() {
        for (let frame = 0; frame < 12 && pending !== undefined; frame++) {
            now += 16;
            const run = pending;
            const delay = run();
            if (pending === run && delay === undefined) pending = undefined;
        }
        check(pending === undefined, "Layout budget fixture scheduler did not go idle");
        check(failures.length === 0, failures.join("\n"));
    }

    function measure<T>(label: string, runs: number, task: (this: void) => T): T {
        const before = { ...counts };
        const started = os.clock();
        const result = task();
        const ms = (os.clock() - started) * 1000 / runs;
        const points = counts.points - before.points, sizes = counts.sizes - before.sizes;
        const dimensionWrites = counts.dimensionWrites - before.dimensionWrites;
        const layoutJobs = counts.layoutJobs - before.layoutJobs;
        print("layout-budget " + label + " runs=" + runs + " mock_lua_cpu_ms_per_run=" + format(ms)
            + " queue_calls=" + (counts.queueCalls - before.queueCalls) + " jobs=" + (counts.jobs - before.jobs)
            + " layout_jobs=" + layoutJobs + " SetPoint=" + points + " SetSize=" + sizes
            + " SetWidth/SetHeight=" + dimensionWrites + " ClearAllPoints=" + (counts.clears - before.clears));
        if (label !== "unchanged") check(layoutJobs === runs, "Layout budget fixture expected one layout job per " + label + " run");
        if (label === "unchanged") {
            check(counts.queueCalls === before.queueCalls && layoutJobs === 0,
                "A resize unrelated to layout must not enqueue a layout job");
            check(points === 0 && sizes === 0 && dimensionWrites === 0 && counts.clears === before.clears,
                "An unchanged layout must not write native points or sizes");
        }
        return result;
    }

    const mounted = measure("cold", 1, () => {
        const result = value(mountNative(parent as unknown as FrameParent, runtime, () => view(tree)));
        drain();
        return result;
    });
    check(counts.nodes === nodeCount, "Layout budget fixture did not mount its " + nodeCount + " frame tree");

    function resizeWidth() {
        width = width === 480 ? 520 : 480;
        parent.SetSize(width, height);
    }
    measure("warm", rounds, () => {
        for (let run = 0; run < rounds; run++) {
            resizeWidth();
            drain();
        }
    });
    measure("burst-" + burstSize, rounds, () => {
        for (let run = 0; run < rounds; run++) {
            for (let edit = 0; edit < burstSize; edit++) resizeWidth();
            drain();
        }
    });
    measure("unchanged", rounds, () => {
        for (let run = 0; run < rounds; run++) {
            height = height === 360 ? 400 : 360;
            parent.SetSize(width, height);
            drain();
        }
    });
    value(mounted.dispose());
    drain();
}

const solverCounters = { solve: 0, prepareVisits: 0, childReads: 0 };

class CountedNode implements FlexNode {
    readonly style: FlexStyle;
    readonly fullWidth?: true;
    private readonly entries?: FlexNode[];
    private lastSolve = 0;

    constructor(node: LayoutNode) {
        this.style = node.style;
        this.fullWidth = node.fullWidth;
        this.entries = node.children?.map(child => new CountedNode(child));
    }

    // Reading children observes prepare, including extra property reads from emitted Lua.
    get children(): readonly FlexNode[] | undefined {
        solverCounters.childReads++;
        if (this.lastSolve !== solverCounters.solve) {
            this.lastSolve = solverCounters.solve;
            solverCounters.prepareVisits++;
        }
        return this.entries;
    }
}

function measureSolver(tree: LayoutNode) {
    const input = new CountedNode(tree);
    const started = os.clock();
    for (let solve = 1; solve <= rounds; solve++) {
        solverCounters.solve = solve;
        solveFlex(input, { width: solve % 2 === 0 ? 480 : 520 });
    }
    const ms = (os.clock() - started) * 1000 / rounds;
    print("layout-budget pure-solver runs=" + rounds + " prepare_node_visits_per_solve=" + (solverCounters.prepareVisits / rounds)
        + " prepare_child_reads_per_solve=" + (solverCounters.childReads / rounds) + " mock_lua_cpu_ms_per_run=" + format(ms));
}

const tree = sampleTree();
print("layout-budget tree_nodes=" + nodeCount + " (Lua 5.1 os.clock; native counters are totals)");
measureNative(tree);
measureSolver(tree);
