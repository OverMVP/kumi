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
        // Inside a setup, computed values hold a Result. Share plain functions between them instead.
        const elapsed = () => clock.elapsed(start, now.value);
        const session = computed(elapsed);
        const best = computed(() => clock.record(longest.value, elapsed()));

        // Save the record when the player logs out or reloads, not every second.
        useEvent("PLAYER_LOGOUT", () => {
            longest.value = clock.record(longest.value, elapsed());
        });

        return { session, best, longest: readonly(longest) };
    },
    { persist: { pick: ["longest"] } },
);
