import type { Binding, FocusRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import { artwork } from "../api/native-art";
import { Button } from "./Button";
import { focusNodeRef } from "./focus-ref";

interface ToggleProps {
    readonly label: string;
    readonly value: ReadonlyRef<boolean>;
    readonly disabled?: Binding<boolean>;
    readonly ref?: FocusRef;
    onChange(this: void, value: boolean): void;
    onBlur?(this: void): void;
}

export function Toggle(props: ToggleProps) {
    function toggle() {
        props.onChange(!props.value.value);
        props.onBlur?.();
    }
    return (
        <Button width={46} height={22} checked={props.value} disabled={props.disabled} accessibleLabel={props.label}
            ref={focusNodeRef<"button">(props.ref)} classes={styles.switch} onClick={toggle}>
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOff}
                shown={computed(() => !props.value.value)} />
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOn} shown={props.value} />
        </Button>
    );
}
