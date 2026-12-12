import { withReactiveScope } from "../src/reactive-scope";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canWriteRegion } from "./frame-access";
import type { Frame } from "./frames";
import { tryUseEvent } from "./hooks";
import type { NativeButtonSource } from "./native-button";

/** Reconnect native sources that appear when Blizzard loads a panel. */
export function observedNativeButtonSource(this: void, read: NativeButtonSource["read"], host: (this: void) => Frame | undefined,
    observe: (this: void, frame: Frame, scope: RuntimeScope, refresh: (this: void) => void) => Result<void>): NativeButtonSource {
    function watch(this: void, scope: RuntimeScope, refresh: (this: void) => void): Result<void> {
        let current: Frame | undefined;
        let owner: RuntimeScope | undefined;
        function connect(this: void) {
            const next = host();
            if (next !== current) {
                owner?.dispose();
                owner = undefined;
                current = undefined;
                if (next !== undefined && canWriteRegion(next)) {
                    owner = scope.fork();
                    const observed = observe(next, owner, refresh);
                    if (observed.ok) current = next;
                    else {
                        owner.dispose();
                        owner = undefined;
                        scope.nextTick(() => observed);
                    }
                }
            }
            refresh();
        }
        const watched = withReactiveScope(scope, () => {
            const loaded = tryUseEvent("ADDON_LOADED", connect);
            if (!loaded.ok) return loaded;
            const login = tryUseEvent("PLAYER_LOGIN", connect);
            if (!login.ok) return login;
            const regen = tryUseEvent("PLAYER_REGEN_ENABLED", connect);
            if (!regen.ok) return regen;
            connect();
            return ok(undefined);
        });
        return watched.ok ? watched.value : watched;
    }
    return { read, observe: watch };
}
