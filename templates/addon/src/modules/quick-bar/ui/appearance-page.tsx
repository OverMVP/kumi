import { useForm } from "@kumi/form";
import { computed, ref, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { RangeInput } from "../../../shared/ui/RangeInput";
import { Toggle } from "../../../shared/ui/Toggle";
import { appearanceDefaults, readAppearance, type Appearance } from "../model/state";
import type { EditorContext } from "./editor-context";
import { editorShell } from "./editor-shell";

export function appearancePage(this: void, context: EditorContext) {
    const form = useForm({ defaultValues: readAppearance(context.store.snapshot()) });
    const saved = ref("Changes saved");
    const message = computed(() => context.locked.value ? "Editing resumes after combat." : saved.value);

    function change(patch: Partial<Appearance>) {
        const applied = context.commands.appearance(patch);
        if (applied.ok) form.setValues(patch);
        saved.value = applied.ok ? "Changes saved" : applied.reason;
    }

    const slots = form.register("count");
    const size = form.register("size");
    const opacity = form.register("opacity");
    const vertical = form.register("vertical");
    const reduceMotion = form.register("reducedMotion");

    function setting(label: string, value: ReadonlyRef<number>, min: number, max: number, suffix: string,
        write: (this: void, value: number) => void) {
        return (
            <div className={styles.setting}>
                <span className={styles.settingLabel} value={label} />
                <RangeInput width={254} min={min} max={max} label={label}
                    value={value} disabled={context.locked} onChange={write} />
                <div className={styles.chip}>
                    <span className={styles.settingValue} value={computed(() => String(value.value) + suffix)} />
                </div>
            </div>
        );
    }

    return editorShell(context, (
        <div className={styles.appearance}>
            {setting("Slots", slots.value, 1, 10, "", count => change({ count }))}
            {setting("Icon size", size.value, 26, 54, "", size => change({ size }))}
            {setting("Opacity", opacity.value, 30, 100, "%", opacity => change({ opacity }))}
            <div className={styles.setting}>
                <span className={styles.settingLabel}>Orientation</span>
                <Button width={123} label="Horizontal" checked={computed(() => !vertical.value.value)}
                    disabled={context.locked} onClick={() => change({ vertical: false })} />
                <Button width={123} label="Vertical" checked={vertical.value}
                    disabled={context.locked} onClick={() => change({ vertical: true })} />
            </div>
            <div className={styles.setting}>
                <span className={styles.settingLabel}>Reduce motion</span>
                <div className={styles.spacer} />
                <Toggle label="Reduce motion" checked={reduceMotion.value} disabled={context.locked}
                    onChange={value => change({ reducedMotion: value })} />
            </div>
        </div>
    ), (
        <div className={styles.footer}>
            <span className={styles.feedback} value={message} />
            <Button width={72} label="Reset" disabled={context.locked} onClick={() => {
                const result = context.commands.reset();
                if (result.ok) form.setValues(appearanceDefaults());
                saved.value = result.ok ? "Appearance reset" : result.reason;
            }} />
        </div>
    ));
}
