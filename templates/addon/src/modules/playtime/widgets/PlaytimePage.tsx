import { computed } from "@kumi/state";
import styles from "@kumi/styles/modules/playtime/ui/Playtime";
import { formatDuration } from "../../../shared/lib/format";
import { usePlaytimeStore } from "../model/playtime.store";

/** A window page added by the plugin. It disappears when the plugin is turned off. */
export function PlaytimePage() {
    const playtime = usePlaytimeStore();
    const session = computed(() => formatDuration(playtime.session));
    const longest = computed(() => "Longest session: " + formatDuration(playtime.best));
    return (
        <div className={styles.page}>
            <span className={styles.note} value="This session" />
            <span className={styles.big} value={session} />
            <span className={styles.note} value={longest} />
        </div>
    );
}
