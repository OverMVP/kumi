import { computed, ref, storeToRefs } from "@kumi/state";
import styles from "@kumi/styles/app/layout/AppWindow";
import { usePlugins, type PluginInfo } from "@kumi/wow";
import { Button } from "../../../../shared/ui/Button";
import { Toggle } from "../../../../shared/ui/Toggle";

export const title = "Plugins";
export const order = 90;

const STATUS: Record<PluginInfo["status"], string> = {
    off: "Off",
    waiting: "Starts after a reload",
    loading: "Loading",
    ready: "Running",
    error: "Failed",
};

/** Turn plugins on or off. Kumi changes the addon list and asks for a reload. */
export default function PluginsPage() {
    const plugins = usePlugins();
    const { list, reloadRequired } = storeToRefs(plugins);
    const isEmpty = computed(() => list.value.length === 0);
    return (
        <div className={styles.list}>
            {list.value.map((plugin) => {
                const isEnabled = ref(plugin.enabled);
                return (
                    <div key={plugin.id} className={styles.listRow}>
                        <div className={styles.listText}>
                            <span className={styles.listTitle} value={plugin.title} />
                            <span
                                className={styles.listNote}
                                value={
                                    plugin.error ??
                                    STATUS[plugin.status] + (plugin.notes === "" ? "" : " · " + plugin.notes)
                                }
                            />
                        </div>
                        <Toggle
                            value={isEnabled}
                            onChange={(enabled) => {
                                plugins.setEnabled(plugin.id, enabled);
                            }}
                        />
                    </div>
                );
            })}
            <span className={styles.listNote} shown={isEmpty} value="This addon has no plugins." />
            <Button primary label="Reload UI" shown={reloadRequired} onClick={plugins.reload} />
        </div>
    );
}
