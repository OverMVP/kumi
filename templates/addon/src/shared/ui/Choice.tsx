import type { Binding, FocusRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import { Button } from "./Button";

export interface ChoiceOption<Value extends string> {
    readonly value: Value;
    readonly label: string;
}

interface ChoiceProps<Value extends string> {
    readonly options: readonly ChoiceOption<Value>[];
    readonly value: ReadonlyRef<Value>;
    readonly disabled?: Binding<boolean>;
    readonly ref?: FocusRef;
    onChange(this: void, value: Value): void;
    onBlur?(this: void): void;
}

/** A row of buttons for picking one value. */
export function Choice<Value extends string>(props: ChoiceProps<Value>) {
    function pick(value: Value) {
        props.onChange(value);
        props.onBlur?.();
    }
    return (
        <div className={styles.choice}>
            {props.options.map((option) => {
                const isSelected = computed(() => props.value.value === option.value);
                return (
                    <Button
                        key={option.value}
                        label={option.label}
                        disabled={props.disabled}
                        checked={isSelected}
                        onClick={() => pick(option.value)}
                    />
                );
            })}
        </div>
    );
}
