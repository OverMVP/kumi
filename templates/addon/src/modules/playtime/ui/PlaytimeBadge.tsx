import { computed } from "@kumi/state";
import styles from "@kumi/styles/modules/playtime/ui/Playtime";
import { formatDuration } from "../../../shared/lib/format";
import { usePlaytimeStore } from "../model/playtime.store";

/** Session time, shown in the greeting panel's footer. */
export function PlaytimeBadge() {
    const playtime = usePlaytimeStore();
    return <span className={styles.badge} value={computed(() => formatDuration(playtime.session))} />;
}
