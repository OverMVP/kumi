import { useForm } from "@kumi/form";
import { computed, ref, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { RangeInput } from "../../../shared/ui/RangeInput";
import { Toggle } from "../../../shared/ui/Toggle";
import { readAppearance } from "../model/state";
import type { EditorContext } from "./editor-context";
import { EditorShell } from "./editor-shell";

export function appearancePage(this: void, context: EditorContext) {
    const saved = ref("Changes saved");
    const message = computed(() => context.locked.value ? "Editing resumes after combat." : saved.value);
    const form = useForm({
        defaultValues: readAppearance(context.store.snapshot()),
        values: {
            field: context.store.field,
            patch: values => {
                const applied = context.commands.appearance(values);
                saved.value = applied.ok ? "Changes saved" : applied.reason;
                return applied;
            },
        },
    });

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

    const content = (
        <div className={styles.appearance}>
            {setting("Slots", slots.value, 1, 10, "", slots.onChange)}
            {setting("Icon size", size.value, 26, 54, "", size.onChange)}
            {setting("Opacity", opacity.value, 30, 100, "%", opacity.onChange)}
            <div className={styles.setting}>
                <span className={styles.settingLabel}>Orientation</span>
                <Button width={123} label="Horizontal" checked={computed(() => !vertical.value.value)}
                    disabled={context.locked} onClick={() => vertical.onChange(false)} />
                <Button width={123} label="Vertical" checked={vertical.value}
                    disabled={context.locked} onClick={() => vertical.onChange(true)} />
            </div>
            <div className={styles.setting}>
                <span className={styles.settingLabel}>Reduce motion</span>
                <div className={styles.spacer} />
                <Toggle label="Reduce motion" checked={reduceMotion.value} disabled={context.locked}
                    onChange={reduceMotion.onChange} />
            </div>
        </div>
    );
    const footerActions = (
        <>
            <Button width={72} label="Reset" disabled={context.locked} onClick={() => {
                const result = context.commands.reset();
                saved.value = result.ok ? "Appearance reset" : result.reason;
            }} />
        </>
    );
    const props = { context, content, feedback: message, footerActions };
    return <EditorShell {...props} />;
}
