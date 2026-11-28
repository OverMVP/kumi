import { bindValue } from "../src/bindings";
import type { ActionSlot, Binding, Element } from "../src/elements";
import { withReactiveScope } from "../src/reactive-scope";
import { fail, formatFailure, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import { hasCursorAction } from "./cursor";
import { createEventDispatcher } from "./event-dispatcher";
import type { Button } from "./frames";
import { readLayoutValue } from "./layout-view";
import { api, isSecret, reveal } from "./native";
import { createProtectedLayoutUpdate } from "./protected-layout";
import { readableApi } from "./readable-api";

type Receive = (this: void) => Result<boolean> | void;
type DropButton = Button & {
    SetScript(this: object, event: "OnReceiveDrag", receive?: (this: void) => void): void;
};
type SecureButton = DropButton & {
    SetAttribute(this: object, key: string, value?: string | number | boolean): void;
};
const events = createEventDispatcher();

export function unlockedActionSlot(): boolean {
    return reveal(api.InCombatLockdown()) === false;
}

function report(failure: Failure) {
    api.geterrorhandler()(formatFailure(failure));
}

function showText(button: Button, text: string) {
    const tooltip = api.GameTooltip;
    if (tooltip === undefined) return;
    tooltip.SetOwner(button, "ANCHOR_TOP");
    tooltip.SetText(text);
    tooltip.Show();
}

export function listenForDrop(button: Button, scope: RuntimeScope, receive?: Receive) {
    if (receive === undefined) return;
    const target = button as DropButton;
    button.RegisterForDrag("LeftButton");
    target.SetScript("OnReceiveDrag", () => {
        if (!scope.isActive() || !unlockedActionSlot()) return;
        const attempt = scope.protect(receive);
        if (!attempt.ok) report(attempt);
        else if (attempt.value?.ok === false) showText(button, attempt.value.reason);
    });
    const cleanup = scope.onDispose(() => { target.SetScript("OnReceiveDrag", undefined); });
    return cleanup.ok ? undefined : cleanup;
}

function sameAction(previous: ActionSlot | undefined, next: ActionSlot | undefined) {
    return previous?.kind === next?.kind && previous?.id === next?.id;
}

function prepareSecureButton(button: Button) {
    const target = button as SecureButton;
    target.SetAttribute("useOnKeyDown", false);
    button.RegisterForClicks("LeftButtonUp");
    return target;
}

export function bindSecureMacro(button: Button, scope: RuntimeScope, source: Binding<string | undefined>) {
    const target = prepareSecureButton(button);
    let applied: string | undefined;
    let pending: string | undefined;
    const write = createProtectedLayoutUpdate(() => {
        if (applied === pending) return;
        if (pending === undefined) target.SetAttribute("type", undefined);
        target.SetAttribute("macrotext", pending);
        if (applied === undefined && pending !== undefined) target.SetAttribute("type", "macro");
        applied = pending;
    }, { scope, label: "Secure macro button" });
    if (!write.ok) return write;
    return bindValue(scope, source, text => {
        if (isSecret(text)) return;
        pending = typeof text === "string" && text.trim() !== "" ? text : undefined;
        const result = write.value.request();
        if (!result.ok) report(result);
    }, (previous, next) => !isSecret(previous) && !isSecret(next) && previous === next);
}

export function bindSecureAction(button: Button, scope: RuntimeScope, source: Binding<ActionSlot | undefined>, receive?: Receive) {
    const target = prepareSecureButton(button);
    let applied: ActionSlot | undefined;
    let pending: ActionSlot | undefined;
    const protectedWrite = createProtectedLayoutUpdate(() => {
        const next = pending;
        if (sameAction(applied, next)) return;
        if (applied !== undefined && applied.kind !== next?.kind) target.SetAttribute(applied.kind, undefined);
        if (next !== undefined) target.SetAttribute(next.kind, next.kind === "item" ? "item:" + String(next.id) : next.id);
        if (applied?.kind !== next?.kind) target.SetAttribute("type", next?.kind);
        applied = next;
    }, { scope, label: "Secure action button" });
    if (!protectedWrite.ok) return protectedWrite;
    const write = protectedWrite.value.request;
    const binding = bindValue(scope, source, value => {
        if (isSecret(value) || isSecret(value?.kind) || isSecret(value?.id)) return;
        if (value !== undefined && (value.kind !== "item" && value.kind !== "spell" && value.kind !== "toy"
            || !(value.id > 0 && value.id <= 2147483647 && Math.floor(value.id) === value.id))) return;
        pending = value;
        const result = write();
        if (!result.ok) report(result);
    }, (previous, next) => !isSecret(previous) && !isSecret(next)
        && !isSecret(previous?.kind) && !isSecret(next?.kind) && !isSecret(previous?.id) && !isSecret(next?.id)
        && sameAction(previous, next));
    if (binding !== undefined) return binding;

    let unwatch: Cancel | undefined;
    function tooltip() {
        const gameTooltip = api.GameTooltip;
        if (gameTooltip === undefined) return;
        if (receive !== undefined && unlockedActionSlot() && hasCursorAction()) {
            showText(button, "Drop to assign");
            return;
        }
        const action = applied;
        if (action === undefined) {
            showText(button, "Empty slot. Drag an action here.");
            return;
        }
        gameTooltip.SetOwner(button, "ANCHOR_TOP");
        if (action.kind === "spell") gameTooltip.SetSpellByID(action.id);
        else if (action.kind === "toy" && gameTooltip.SetToyByItemID !== undefined) gameTooltip.SetToyByItemID(action.id);
        else gameTooltip.SetItemByID(action.id);
        gameTooltip.Show();
    }
    function leave() {
        if (unwatch === undefined) return;
        unwatch();
        unwatch = undefined;
        api.GameTooltip?.Hide();
    }
    button.HookScript("OnEnter", () => {
        if (!scope.isActive()) return;
        tooltip();
        if (unwatch !== undefined) return;
        const watch = events.on(scope, "CURSOR_CHANGED", tooltip);
        if (watch.ok) unwatch = watch.value;
        else report(watch);
    });
    button.HookScript("OnLeave", leave);
    const cleanup = scope.onDispose(leave);
    if (!cleanup.ok) return cleanup;
    return listenForDrop(button, scope, receive);
}

export function bindActionVisibility(button: Button, scope: RuntimeScope, source: Binding<boolean>,
    mount: (this: void, owner: RuntimeScope) => Failure | undefined): Failure | undefined {
    let desired = false;
    let visible: boolean | undefined;
    let mounted = false;
    const update = createProtectedLayoutUpdate(() => {
        const next = desired;
        if (next === visible) return;
        if (next && !mounted) {
            const owner = scope.fork();
            const created = withReactiveScope(owner, () => mount(owner));
            const failure = created.ok ? created.value : created;
            if (failure !== undefined) {
                owner.dispose();
                return failure;
            }
            if (!owner.isActive()) return fail("Action content disposed during mount");
            mounted = true;
        }
        button.SetShown(next);
        visible = next;
    }, { scope, label: "Secure action visibility" });
    if (!update.ok) return update;

    // watch runs the change callback outside the source's observer. Mounting the body must not track into it.
    const observed = scope.watch(() => readLayoutValue(source), next => {
        if (!next.ok) return next;
        if (typeof next.value !== "boolean") return fail("Secure action visibility requires a readable boolean");
        desired = next.value;
        const applied = update.value.request();
        if (!applied.ok) return applied;
    }, true);
    return observed.ok ? undefined : observed;
}

interface DragStart {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
}

export function bindButtonMove(button: Button, scope: RuntimeScope,
    { onMove, onMoveEnd, onMoveCancel }: Element<"button">["props"]) {
    if (onMove === undefined && onMoveEnd === undefined) return;
    let start: DragStart | undefined;

    function stop() {
        const previous = start;
        if (previous === undefined) return undefined;
        start = undefined;
        button.SetScript("OnUpdate", undefined);
        return previous;
    }

    function cancel() {
        if (stop() !== undefined && scope.isActive()) onMoveCancel?.();
    }

    button.RegisterForDrag("LeftButton");
    button.SetScript("OnDragStart", () => {
        if (!scope.isActive() || !unlockedActionSlot() || reveal(button.IsEnabled()) !== true) return;
        const [x, y] = readableApi.GetCursorPosition();
        const scale = reveal(button.GetEffectiveScale());
        if (x === undefined || y === undefined || scale === undefined || scale <= 0) return;
        start = { x, y, scale };
        if (onMove === undefined) return;
        button.SetScript("OnUpdate", () => {
            const origin = start;
            if (origin === undefined || !unlockedActionSlot()) return;
            const [nextX, nextY] = readableApi.GetCursorPosition();
            if (nextX !== undefined && nextY !== undefined) onMove((nextX - origin.x) / origin.scale, (nextY - origin.y) / origin.scale);
        });
    });
    button.SetScript("OnDragStop", () => {
        const origin = stop();
        if (origin === undefined) return;
        if (scope.isActive() && unlockedActionSlot()) {
            const [x, y] = readableApi.GetCursorPosition();
            if (x !== undefined && y !== undefined) {
                onMoveEnd?.((x - origin.x) / origin.scale, (y - origin.y) / origin.scale);
                return;
            }
        }
        onMoveCancel?.();
    });
    button.HookScript("OnHide", cancel);
    const combat = events.on(scope, "PLAYER_REGEN_DISABLED", cancel);
    if (!combat.ok) return combat;
    const cleanup = scope.onDispose(() => {
        cancel();
        button.SetScript("OnDragStart", undefined);
        button.SetScript("OnDragStop", undefined);
    });
    return cleanup.ok ? undefined : cleanup;
}
