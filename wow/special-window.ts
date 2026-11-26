import type { LuaMultiReturn } from "@kumi/wow-generated";
import type { OwnedLuaArray } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import { clock } from "./clock";
import { canAccessRegion } from "./frame-access";
import { createFrame, type Frame } from "./frames";
import { rawField, setRawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { protectNative } from "./protect";

type CloseHandler = (this: void) => void;
type SpecialFrames = OwnedLuaArray<unknown>;

export interface SpecialWindowProxy {
    setCloseHandler(this: void, close?: CloseHandler): Result<void>;
    cancel(this: void): Result<void>;
}

interface Registration {
    list: SpecialFrames;
    name: string;
    frame: Frame;
}

declare function type(this: void, value: unknown): string;
type Row = LuaMultiReturn<[key: unknown, value: unknown]>;
type Rows = Iterable<Row> & { readonly __tstlIterable: "Iterable" }
    & LuaMultiReturn<[(this: void, list: SpecialFrames, key: unknown) => Row, SpecialFrames, undefined]>;

declare function pairs(this: void, list: SpecialFrames): Rows;
declare const table: { remove(this: void, list: SpecialFrames, row: number): unknown };

let sequence = 0;

function readList(): SpecialFrames | undefined {
    const list = reveal(rawField(api, "UISpecialFrames"));
    if (type(list) === "table") return list as SpecialFrames;
}

function occupied(value: unknown): boolean {
    return isSecret(value) || value !== undefined;
}

function findRow(list: SpecialFrames, name: string): Result<number | undefined> {
    let row: number | undefined;
    for (const [key, value] of pairs(list)) {
        if (reveal(value) !== name) continue;
        const index = reveal(key);
        if (typeof index !== "number" || row !== undefined) return fail("Special window name has ambiguous registrations");
        row = index;
    }
    return ok(row);
}

function ownsRegistration({ list, name, frame }: Registration): boolean {
    return readList() === list && reveal(rawField(api, name)) === frame;
}

function nativeFailure(problem: unknown): Failure {
    const reason = reveal(problem);
    return fail(typeof reason === "string" ? reason : "Native special window operation failed");
}

function report(problem: unknown): void {
    protectNative(() => api.geterrorhandler()(problem));
}

function queueRemoval(registration: Registration): void {
    // The timer outlives its owner. Only the native registration is retained here.
    clock(0, () => {
        const [ran, result] = protectNative(() => {
            if (!ownsRegistration(registration)) return fail("Special window registration was replaced before cleanup");
            const { list, name } = registration;
            const found = findRow(list, name);
            if (!found.ok) return found;
            const row = found.value;
            if (row === undefined) return ok(undefined);
            const length = list.length;
            let dense = row >= 1 && row <= length && row % 1 === 0;
            for (let i = 1; dense && i <= length; i++) dense = occupied(rawField(list, i));
            if (dense) table.remove(list, row);
            else setRawField(list, row, undefined);
            return ok(undefined);
        });
        if (!ran) report(result);
        else if (!result.ok) report(result.reason);
    });
}

function isUnprotected(frame: Frame): boolean {
    if (!canAccessRegion(frame)) return false;
    const [protectedState] = frame.IsProtected();
    return reveal(protectedState) === false;
}

function bind(registration: Registration, initialOwner: RuntimeScope): Result<SpecialWindowProxy> {
    const { list, name, frame } = registration;
    let owner: RuntimeScope | undefined;
    let unlink: Cancel | undefined;
    let pending: Cancel | undefined;
    let generation = 0;
    let close: CloseHandler | undefined;
    let armed = false;
    let registered = false;
    let waiting = true;

    function stopPending(): void {
        ++generation;
        const stop = pending;
        pending = undefined;
        stop?.();
    }

    function cancel(): Result<void> {
        if (owner === undefined) return ok(undefined);
        owner = undefined;
        close = undefined;
        armed = false;

        let failure: Failure | undefined;
        function attempt(step: (this: void) => void) {
            const [ran, problem] = protectNative(step);
            if (!ran) {
                failure ??= nativeFailure(problem);
                report(problem);
            }
        }

        const detach = unlink;
        unlink = undefined;
        if (detach) attempt(detach);
        attempt(stopPending);
        attempt(() => frame.SetScript("OnHide", undefined));
        attempt(() => frame.Hide());
        if (registered) {
            registered = false;
            attempt(() => queueRemoval(registration));
        }
        return failure ?? ok(undefined);
    }

    function apply(): Result<void> {
        if (!ownsRegistration(registration)) return fail("Special window registration was replaced");
        if (!isUnprotected(frame)) return fail("Special window frame is protected or inaccessible");
        const found = findRow(list, name);
        if (!found.ok) return found;
        if (registered) {
            if (found.value === undefined) return fail("Special window registration was removed");
        } else {
            const row = list.length + 1;
            if (found.value !== undefined || occupied(rawField(list, row))) return fail("Special window registration collided");
            setRawField(list, row, name);
            registered = true;
        }
        const shown = reveal(frame.IsShown());
        if (typeof shown !== "boolean") return fail("Special window visibility is unreadable");
        armed = close !== undefined;
        if (armed && !shown) frame.Show();
        if (!armed && shown) frame.Hide();
        return ok(undefined);
    }

    function scheduleBoundary(): void {
        if (pending !== undefined) return;
        const ticket = ++generation;
        pending = clock(0, () => {
            if (ticket !== generation || !owner?.isActive()) return;
            pending = undefined;
            waiting = false;
            const [ran, result] = protectNative(apply);
            if (ran && result.ok) return;
            cancel();
            if (!ran) report(result);
            else if (!result.ok) report(result.reason);
        });
    }

    function onHide(this: void, self: Frame): void {
        if (!armed || self !== frame || !owner?.isActive()) return;
        const [read, hidden] = protectNative(() => reveal(self.IsShown()) === false && ownsRegistration(registration));
        if (!read) {
            report(hidden);
            return;
        }
        if (!hidden) return;
        const selected = close;
        close = undefined;
        armed = false;
        waiting = true;
        if (selected) {
            const [ran, problem] = protectNative(selected);
            if (!ran) report(problem);
        }
    }

    function setCloseHandler(next?: CloseHandler): Result<void> {
        if (!owner?.isActive()) return fail("Special window proxy requires an active scope");
        close = next;
        if (!registered) return ok(undefined);
        if (next === undefined) armed = false;
        const [ran, result] = protectNative(() => {
            if (!waiting) return apply();
            if (next === undefined) stopPending();
            else scheduleBoundary();
            return ok(undefined);
        });
        if (ran && result.ok) return result;
        cancel();
        if (ran) return result;
        report(result);
        return nativeFailure(result);
    }

    owner = initialOwner;
    const cleanup = owner.onDispose(() => { cancel(); });
    if (!cleanup.ok) {
        cancel();
        return cleanup;
    }
    unlink = cleanup.value;
    const [installed, problem] = protectNative(() => {
        frame.SetScript("OnHide", onHide);
        scheduleBoundary();
    });
    if (!installed) {
        cancel();
        report(problem);
        return nativeFailure(problem);
    }
    return ok({ setCloseHandler, cancel });
}

/** One native special-window proxy for a manager. First registration and arming occur at the next clock boundary. */
export function createSpecialWindowProxy(this: void, parent: Frame | undefined, namePrefix: string,
    ownerScope: RuntimeScope | undefined = currentScope()): Result<SpecialWindowProxy> {
    if (!ownerScope?.isActive()) return fail("Special window proxy requires an active scope");
    const prefix = reveal(namePrefix);
    if (typeof prefix !== "string" || prefix === "") return fail("Special window proxy requires a name prefix");
    const [ran, result] = protectNative(() => {
        const list = readList();
        if (list === undefined) return fail("UISpecialFrames is unavailable");
        if (isSecret(parent) || parent !== undefined && !isUnprotected(parent)) return fail("Special window parent is protected or inaccessible");

        const name = prefix + "_" + ++sequence;
        if (occupied(rawField(api, name))) return fail("Special window global name already exists");
        const found = findRow(list, name);
        if (!found.ok) return found;
        if (found.value !== undefined) return fail("Special window name is already registered");

        const frame = createFrame("Frame", name, parent);
        if (!isUnprotected(frame)) return fail("Special window frame is protected or inaccessible");
        if (reveal(frame.GetName()) !== name || reveal(rawField(api, name)) !== frame) {
            return fail("Special window frame identity could not be confirmed");
        }
        const [hidden, problem] = protectNative(() => frame.Hide());
        if (!hidden) {
            protectNative(() => frame.Hide());
            report(problem);
            return nativeFailure(problem);
        }
        return bind({ list, name, frame }, ownerScope);
    });
    if (ran) return result;
    report(result);
    return nativeFailure(result);
}
