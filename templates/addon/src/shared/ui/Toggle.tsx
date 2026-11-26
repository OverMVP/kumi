import type { Binding, NodeRef, ReadonlyRef } from "@kumi/core";
import { computed } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import { Button } from "./Button";
import { artwork } from "../api/native-art";

interface ToggleProps {
    label: string;
    checked: ReadonlyRef<boolean>;
    disabled?: Binding<boolean>;
    ref?: NodeRef<"button">;
    onChange(this: void, value: boolean): void;
}

export function Toggle(props: ToggleProps) {
    const { label, checked, disabled, onChange } = props;
    return (
        <Button width={46} height={22} checked={checked} disabled={disabled} accessibleLabel={label} ref={props.ref}
            classes={styles.switch} onClick={() => onChange(!checked.value)}>
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOff}
                shown={computed(() => !checked.value)} />
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOn} shown={checked} />
        </Button>
    );
}
