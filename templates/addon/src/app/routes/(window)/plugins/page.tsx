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
    return (
        <div className={styles.list}>
            {list.value.map((plugin) => (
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
                        label={plugin.title}
                        value={ref(plugin.enabled)}
                        onChange={(enabled) => {
                            plugins.setEnabled(plugin.id, enabled);
                        }}
                    />
                </div>
            ))}
            <span
                className={styles.listNote}
                shown={computed(() => list.value.length === 0)}
                value="This addon has no plugins."
            />
            <Button primary label="Reload UI" shown={reloadRequired} onClick={plugins.reload} />
        </div>
    );
}
