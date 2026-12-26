import { currentScope } from "../src/reactive-scope";
import { ref, type ReadonlyRef, type SignalRef } from "../src/reactivity";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import type { RuntimeScope } from "../src/runtime";
import { fail, ok, type Result } from "../src/result";
import { appContext } from "./app-ui";
import type { EventApi, EventOptions, WoWEvent, WoWEventMap } from "./contract";
import type { Frame } from "./frames";
import { setRawField } from "./lua-table";
import { api, reveal } from "./native";
import { physicalPixel } from "./pixel";

function owner(name: string): RuntimeScope {
    const scope = currentScope();
    if (scope === undefined) throw new Error(name + " works during the setup of a component or store");
    return scope;
}

/**
 * Run `handler` for a WoW event while the calling component or store is alive.
 *
 * ```ts
 * useEvent("PLAYER_MONEY", () => { money.value = readMoney(); });
 * ```
 */
export function useEvent<Event extends WoWEvent>(this: void, event: Event,
    handler: (this: void, ...payload: WoWEventMap[Event]) => void, options?: EventOptions): void {
    const subscribed = tryUseEvent(event, handler, options);
    if (!subscribed.ok) throw new Error(subscribed.reason);
}

/**
 * Run one refresh without arguments on any of the listed WoW events.
 * Each distinct name subscribes once for the current component or store.
 *
 * ```ts
 * useEvents(["UI_SCALE_CHANGED", "DISPLAY_SIZE_CHANGED"], refresh);
 * ```
 */
export function useEvents(this: void, events: readonly WoWEvent[],
    handler: (this: void) => void, options?: EventOptions): void {
    const scope = owner("useEvents");
    const context = appContext();
    if (context === undefined) throw new Error("useEvents needs a running addon");
    const names = events as OwnedReadonlyArray<WoWEvent>;
    if (names.length === 0) return;

    const group = scope.fork();
    function refresh(this: void) { handler(); }
    for (let index = 0; index < names.length; index++) {
        const name = names[index];
        if (names.indexOf(name) !== index) continue;
        const result = context.events.on(group, name, refresh, options);
        if (!result.ok) {
            group.dispose();
            throw new Error(result.reason);
        }
    }
}

/** Attempt an optional subscription that the current WoW client can reject. */
export function tryUseEvent<Event extends WoWEvent>(this: void, event: Event,
    handler: (this: void, ...payload: WoWEventMap[Event]) => void, options?: EventOptions): ReturnType<EventApi["on"]> {
    const scope = currentScope();
    if (scope === undefined) return fail("useEvent works during the setup of a component or store");
    const context = appContext();
    if (context === undefined) return fail("useEvent needs a running addon");
    return context.events.on(scope, event, handler, options);
}

/** Run `cleanup` when the calling component or store goes away. */
export function onCleanup(this: void, cleanup: (this: void) => void): void {
    const registered = owner("onCleanup").onDispose(cleanup);
    if (!registered.ok) throw new Error(registered.reason);
}

/** Follow UIParent size and the size of one display pixel in its coordinate space. */
export function useScreenSize(this: void) {
    const screen = api.UIParent as Frame;
    function read(this: void) {
        const [width, height] = screen.GetSize();
        return { width: reveal(width), height: reveal(height), pixel: physicalPixel(screen) };
    }
    const size = ref(read());
    function refresh(this: void): void { size.value = read(); }
    useEvents(["UI_SCALE_CHANGED", "DISPLAY_SIZE_CHANGED", "PLAYER_ENTERING_WORLD"], refresh);
    return { size, refresh };
}

interface Clock {
    readonly time: SignalRef<number>;
    users: number;
    cancel?: (this: void) => void;
}

const clocks: Record<number, Clock | undefined> = {};

function gameTime() {
    const time = reveal(api.GetTime());
    return typeof time === "number" ? time : 0;
}

function sharedNow(scope: RuntimeScope, interval: number): ReadonlyRef<number> {
    let clock = clocks[interval];
    if (clock === undefined) {
        clock = { time: ref(gameTime()), users: 0 };
        clocks[interval] = clock;
    }
    const shared = clock;
    if (shared.users === 0) {
        shared.time.value = gameTime();
        const ticker = api.C_Timer.NewTicker(interval, () => { shared.time.value = gameTime(); });
        shared.cancel = () => { (ticker as unknown as { Cancel(this: object): void }).Cancel(); };
    }
    shared.users++;
    scope.onDispose(() => {
        shared.users--;
        if (shared.users > 0) return;
        shared.cancel?.();
        shared.cancel = undefined;
        delete clocks[interval];
    });
    return shared.time;
}

/**
 * Game time in seconds. Callers at the same interval share one timer.
 * A gated caller releases its subscription while disabled and holds its last sample.
 */
export function useNow(this: void, interval = 1, enabled?: ReadonlyRef<boolean> | ((this: void) => boolean)): ReadonlyRef<number> {
    const scope = owner("useNow");
    if (!(interval > 0)) throw new Error("useNow needs a positive interval");
    if (enabled === undefined) return sharedNow(scope, interval);
    const time = ref(gameTime());
    let active: RuntimeScope | undefined;
    const watched = scope.watch(enabled, on => {
        if (!on) {
            active?.dispose();
            active = undefined;
            return;
        }
        const running = scope.fork();
        active = running;
        const shared = sharedNow(running, interval);
        const update = running.watch(shared, next => { time.value = next; }, true);
        if (!update.ok) return update;
    }, true);
    if (!watched.ok) scope.nextTick(() => watched);
    return time;
}

function bindCombat(context: NonNullable<ReturnType<typeof appContext>>, state: SignalRef<boolean>): Result<void> {
    const subscriptions = context.scope.fork();
    const started = context.events.on(subscriptions, "PLAYER_REGEN_DISABLED", () => { state.value = true; });
    const registered = started.ok ? context.events.on(subscriptions, "PLAYER_REGEN_ENABLED", () => { state.value = false; }) : started;
    if (!registered.ok) {
        subscriptions.dispose();
        return registered;
    }
    state.value = reveal(api.InCombatLockdown()) === true;
    return ok(undefined);
}

/** Whether the player is in combat. All callers share one pair of listeners for the addon lifetime. */
export function useCombat(this: void): ReadonlyRef<boolean> {
    owner("useCombat");
    const context = appContext();
    if (context === undefined) throw new Error("useCombat needs a running addon");
    if (context.combat !== undefined) return context.combat;
    const state = ref(true);
    context.combat = state;
    const registered = bindCombat(context, state);
    if (!registered.ok) context.scope.nextTick(() => {
        const retried = bindCombat(context, state);
        if (!retried.ok) return retried;
    });
    return state;
}

function commandName(name: string): boolean {
    if (name.length < 2 || name.charCodeAt(0) !== 47) return false;
    for (let index = 1; index < name.length; index++) {
        const code = name.charCodeAt(index);
        const letter = code >= 65 && code <= 90 || code >= 97 && code <= 122;
        const digit = code >= 48 && code <= 57;
        if (!letter && !digit && code !== 95 && code !== 45) return false;
    }
    return true;
}

/**
 * Register a slash command while the caller is alive. The first name is the command's ID.
 *
 * ```ts
 * useSlashCommand(["/sessions", "/st"], input => { useWindow().toggle(); });
 * ```
 */
export function useSlashCommand(this: void, commands: readonly string[], handler: (this: void, input: string) => void): void {
    const scope = owner("useSlashCommand");
    const names = commands as OwnedReadonlyArray<string>;
    if (names.length === 0 || names.some(name => !commandName(name))) {
        throw new Error("useSlashCommand needs names such as /myaddon: a slash, then letters, digits, _ or -");
    }
    const key = "KUMI_" + names[0].slice(1).toUpperCase().split("-").join("_");
    const globals = api as unknown as object;
    const list = api.SlashCmdList;
    if (list === undefined) throw new Error("This client has no slash commands");
    if (list[key] !== undefined) throw new Error("Slash command " + names[0] + " is already registered");
    for (let index = 0; index < names.length; index++) setRawField(globals, "SLASH_" + key + String(index + 1), names[index]);
    list[key] = input => { handler(input.trim()); };
    scope.onDispose(() => {
        list[key] = undefined as never;
        for (let index = 0; index < names.length; index++) setRawField(globals, "SLASH_" + key + String(index + 1), undefined);
    });
}
