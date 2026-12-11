import type { Binding, FocusRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import { artwork } from "../api/native-art";
import { focusNodeRef } from "./focus-ref";

interface ToggleProps {
    readonly label: string;
    readonly value: ReadonlyRef<boolean>;
    readonly disabled?: Binding<boolean>;
    readonly ref?: FocusRef;
    onChange(this: void, value: boolean): void;
    onBlur?(this: void): void;
}

/** An on/off switch. Spread a form field into it: `<Toggle {...register("enabled")} label="Enabled" />`. */
export function Toggle(props: ToggleProps) {
    function toggle() {
        props.onChange(!props.value.value);
        props.onBlur?.();
    }
    return (
        <button
            unstyled
            ariaLabel={props.label}
            checked={props.value}
            disabled={props.disabled}
            nodeRef={focusNodeRef<"button">(props.ref)}
            className={styles.switch}
            onClick={toggle}
        >
            <image
                src={artwork("Dot")}
                className={styles.knobOff}
                nativePixelSnap={false}
                shown={computed(() => !props.value.value)}
            />
            <image src={artwork("Dot")} className={styles.knobOn} nativePixelSnap={false} shown={props.value} />
        </button>
    );
}
