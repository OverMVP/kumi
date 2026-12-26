import type { Binding } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import { artwork } from "../api/native-art";

interface ToggleProps {
    readonly value: ReadonlyRef<boolean>;
    readonly disabled?: Binding<boolean>;
    onChange(this: void, value: boolean): void;
    onBlur?(this: void): void;
}

/** An on/off switch. Spread a form field into it: `<Toggle {...register("enabled")} />`. */
export function Toggle(props: ToggleProps) {
    function toggle() {
        props.onChange(!props.value.value);
        props.onBlur?.();
    }
    return (
        <button unstyled checked={props.value} disabled={props.disabled} className={styles.switch} onClick={toggle}>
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
