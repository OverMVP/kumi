import { Form, useForm, type FormIssue } from "@kumi/form";
import { computed } from "@kumi/state";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { Button } from "../../../shared/ui/Button";
import { Choice } from "../../../shared/ui/Choice";
import { Slider } from "../../../shared/ui/Slider";
import { Toggle } from "../../../shared/ui/Toggle";
import {
    GREETING_DEFAULTS,
    OPACITY_RANGE,
    useGreetingStore,
    type GreetingSettings as Settings,
    type GreetingStyle,
} from "../model/greeting.store";

const STYLES: readonly { value: GreetingStyle; label: string }[] = [
    { value: "friendly", label: "Friendly" },
    { value: "formal", label: "Formal" },
    { value: "pirate", label: "Pirate" },
];

function validate(this: void, values: Readonly<Settings>): readonly FormIssue[] {
    const issues: FormIssue[] = [];
    if (values.opacity < OPACITY_RANGE.min || values.opacity > OPACITY_RANGE.max) {
        issues.push({
            path: ["opacity"],
            message: "Opacity must be between " + OPACITY_RANGE.min + " and " + OPACITY_RANGE.max + ".",
        });
    }
    return issues;
}

/** Settings bound to the greeting store. Each valid change saves right away. */
export function GreetingSettings() {
    const greeting = useGreetingStore();
    const form = useForm<Settings>({
        defaultValues: GREETING_DEFAULTS,
        values: greeting,
        commit: greeting.updateSettings,
        validate,
    });
    const status = computed(() => form.issues.value[0]?.message ?? "Changes are saved as you make them.");
    return (
        <Form form={form}>
            {() => (
                <div className={styles.settings}>
                    <div className={styles.row}>
                        <span className={styles.rowLabel} value="Greeting" />
                        <Choice {...form.register("style")} options={STYLES} />
                    </div>
                    <div className={styles.row}>
                        <span className={styles.rowLabel} value="Show panel" />
                        <Toggle {...form.register("showHud")} label="Show panel" />
                    </div>
                    <div className={styles.row}>
                        <span className={styles.rowLabel} value="Opacity" />
                        <Slider
                            {...form.register("opacity")}
                            label="Opacity"
                            min={OPACITY_RANGE.min}
                            max={OPACITY_RANGE.max}
                            step={5}
                        />
                    </div>
                    <span className={styles.hint} value={status} />
                    <Button
                        label="Reset panel"
                        onClick={() => {
                            greeting.resetHud();
                            form.revert();
                        }}
                    />
                </div>
            )}
        </Form>
    );
}
