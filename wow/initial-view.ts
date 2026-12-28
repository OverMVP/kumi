import { hostFrames } from "../src/frame-scheduler";
import { ownedArray, ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { withReactiveScope } from "../src/reactive-scope";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Job } from "../src/scheduler";
import type { ListHost, MountKeyedList } from "../src/keyed-list";
import type { UIElement } from "../src/elements";

/** Hold the first layout until the whole initial tree is available. */
export function initialLayoutQueue() {
    const jobs = ownedSet<Job>();
    let pending: OwnedReadonlyArray<Job> | undefined;
    let index = 0;
    let pass = 0;
    let collecting = true;

    function stop() {
        collecting = false;
        pending = undefined;
        jobs.clear();
    }

    function step(): true | Failure | undefined {
        if (pending !== undefined && index < pending.length) {
            const job = pending[index++];
            jobs.delete(job);
            return job() ?? true;
        }
        if (jobs.size === 0) { stop(); return; }
        if (++pass > 16) { stop(); return fail("Initial native layout did not settle"); }
        const snapshot = ownedArray<Job>();
        for (const job of jobs) snapshot.push(job);
        pending = snapshot;
        index = 0;
        return true;
    }

    return {
        stage: (job: Job) => {
            if (collecting) jobs.add(job);
            return collecting;
        },
        step,
        stop,
    };
}

export interface InitialViewStages {
    accepts(this: void): boolean;
    push(this: void, owner: RuntimeScope, job: Job): void;
    start(this: void): void;
}

/** Split the first native reconciliation of a list in a hidden window. Keep subsequent updates atomic. */
export function stageInitialRows(this: void, stages: InitialViewStages, mount: MountKeyedList): MountKeyedList {
    return <View>(scope: RuntimeScope, host: ListHost<View>) => {
        interface Row { view?: View }
        interface PendingRow { row: Row; tree: UIElement; owner: RuntimeScope }
        const pending = ownedArray<PendingRow>();
        let collecting = true;
        let published = false;
        let latest: readonly Row[] = [];

        function publish(rows: readonly Row[]) {
            const views = ownedArray<View>();
            for (const row of rows as OwnedReadonlyArray<Row>) if (row.view !== undefined) views.push(row.view);
            host.order(views);
        }

        const failed = mount<Row>(scope, {
            mount: (tree, owner): Result<Row> => {
                if (!collecting) {
                    const result = host.mount(tree, owner);
                    return result.ok ? ok({ view: result.value }) : result;
                }
                const row: Row = {};
                pending.push({ row, tree, owner });
                return ok(row);
            },
            order: rows => {
                if (published) publish(rows);
                else latest = rows;
            },
        });
        collecting = false;
        if (failed !== undefined) return failed;
        // The stage stack runs last-in first-out. Publish once, after all still-live rows and their children.
        stages.push(scope, () => {
            published = true;
            publish(latest);
            latest = [];
        });
        // Each queued callback owns its row even after the staging buffer is cleared.
        const enqueue = (item: PendingRow) => {
            stages.push(item.owner, () => {
                const result = host.mount(item.tree, item.owner);
                if (!result.ok) return result;
                item.row.view = result.value;
            });
        };
        for (let index = pending.length - 1; index >= 0; index--) enqueue(pending[index]);
        pending.length = 0;
    };
}

/** Drain the native children in mount order. First layout runs only after the last child. */
export function stageInitialView(this: void, scope: RuntimeScope, layout: ReturnType<typeof initialLayoutQueue>,
    complete: (this: void, failure?: Failure) => void | Failure, label = "Initial window view"): InitialViewStages {
    const jobs = ownedArray<{ readonly owner: RuntimeScope; readonly run: Job }>();
    const frames = hostFrames(scope);
    const key = {};
    let mounting = true;

    function finish(failure?: Failure) {
        mounting = false;
        if (failure !== undefined) scope.dispose();
        return complete(failure);
    }

    function advance() {
        for (let count = 0; count < 32 && (count === 0 || frames.remainingMs() > 0); count++) {
            if (!scope.isActive()) return;
            if (mounting) {
                const item = jobs.pop();
                if (item === undefined) {
                    mounting = false;
                    return true; // Give layout its own frame budget.
                }
                if (!item.owner.isActive()) continue;
                const result = withReactiveScope(item.owner, item.run);
                const failure = result.ok ? result.value : result;
                if (failure !== undefined) return finish(failure);
            } else {
                const result = scope.protect(layout.step);
                const step = result.ok ? result.value : result;
                if (step === true) continue;
                return finish(step);
            }
        }
        return true;
    }

    scope.onDispose(() => {
        mounting = false;
        jobs.length = 0;
        layout.stop();
        frames.cancel(key);
    });
    return {
        accepts: () => mounting,
        push: (owner, run) => { jobs.push({ owner, run }); },
        start: () => { frames.queue(key, advance, { lane: "user", label }); },
    };
}
