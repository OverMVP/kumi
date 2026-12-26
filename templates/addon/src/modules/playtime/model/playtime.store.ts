import { computed, defineStore, inject, readonly, ref } from "@kumi/state";
import { useEvent, useNow } from "@kumi/wow";
import { PlaytimeService } from "../services/playtime.service";

export const usePlaytimeStore = defineStore(
    "playtime",
    () => {
        const clock = inject(PlaytimeService);
        const start = clock.now();
        const now = useNow(1);
        const longest = ref(0);
        const session = computed(() => clock.elapsed(start, now.value));
        const best = computed(() => clock.record(longest.value, session.value));

        // Save the record when the player logs out or reloads, not every second.
        useEvent("PLAYER_LOGOUT", () => {
            longest.value = best.value;
        });

        return { session, best, longest: readonly(longest) };
    },
    { persist: { pick: ["longest"] } },
);
