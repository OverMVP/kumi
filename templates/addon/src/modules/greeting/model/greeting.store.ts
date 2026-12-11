import { fail, ok, type Result } from "@kumi/core";
import { batch, computed, defineStore, inject, readonly, ref } from "@kumi/state";
import { useEvent } from "@kumi/wow";
import { formatMoney } from "../../../shared/lib/format";
import { GreetingService, type GreetingStyle } from "../services/greeting.service";

export type { GreetingStyle };

export interface GreetingSettings {
    style: GreetingStyle;
    showHud: boolean;
    opacity: number;
}

export const GREETING_DEFAULTS: GreetingSettings = { style: "friendly", showHud: true, opacity: 100 };
export const OPACITY_RANGE = { min: 30, max: 100 } as const;

/**
 * The greeting feature's state. Other modules use it through `useGreetingStore()`.
 * Settings and the HUD position are saved in SavedVariables under "greeting".
 */
export const useGreetingStore = defineStore(
    "greeting",
    () => {
        const greetings = inject(GreetingService);
        const style = ref<GreetingStyle>(GREETING_DEFAULTS.style);
        const showHud = ref(GREETING_DEFAULTS.showHud);
        const opacity = ref(GREETING_DEFAULTS.opacity);
        const waves = ref(0);
        const x = ref(0);
        const y = ref(-160);
        const player = ref(greetings.player());
        const copper = ref(greetings.money());
        const notice = ref("");

        // WoW events update the store while it is alive.
        useEvent("PLAYER_MONEY", () => {
            copper.value = greetings.money();
        });
        useEvent("PLAYER_LEVEL_UP", () => {
            player.value = greetings.player();
        });

        const message = computed(() => greetings.message(style.value, player.value, waves.value));
        const money = computed(() => formatMoney(copper.value));

        /** Play the /wave emote and count it. */
        function wave(this: void): Result<void> {
            if (!greetings.wave()) {
                notice.value = "You can't wave right now.";
                return fail(notice.value);
            }
            notice.value = "";
            waves.value += 1;
            return ok(undefined);
        }

        function updateSettings(this: void, values: Partial<GreetingSettings>): Result<void> {
            const next = values.opacity;
            if (next !== undefined && (next < OPACITY_RANGE.min || next > OPACITY_RANGE.max))
                return fail("Opacity is out of range");
            // A batch saves every changed field once and restores them all if saving fails.
            return batch(() => {
                if (values.style !== undefined) style.value = values.style;
                if (values.showHud !== undefined) showHud.value = values.showHud;
                if (next !== undefined) opacity.value = Math.floor(next);
            });
        }

        function moveHud(this: void, nextX: number, nextY: number): Result<void> {
            return batch(() => {
                x.value = Math.floor(nextX);
                y.value = Math.floor(nextY);
            });
        }

        function resetHud(this: void): Result<void> {
            const reset = moveHud(0, -160);
            return reset.ok ? updateSettings(GREETING_DEFAULTS) : reset;
        }

        return {
            style: readonly(style),
            showHud: readonly(showHud),
            opacity: readonly(opacity),
            waves: readonly(waves),
            x: readonly(x),
            y: readonly(y),
            player: readonly(player),
            notice: readonly(notice),
            message,
            money,
            wave,
            updateSettings,
            moveHud,
            resetHud,
        };
    },
    { persist: { pick: ["style", "showHud", "opacity", "waves", "x", "y"] } },
);
