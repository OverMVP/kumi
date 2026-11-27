import type { Binding, NodeRef } from "@kumi/core";
import type { FormBinding } from "@kumi/form";
import { computed } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import { Button } from "./Button";
import { artwork } from "../api/native-art";

interface ToggleProps {
    label: string;
    field: FormBinding<boolean>;
    disabled?: Binding<boolean>;
    ref?: NodeRef<"button">;
}

export function Toggle(props: ToggleProps) {
    const { label, field, disabled } = props;
    const { value: checked, onChange } = field;
    return (
        <Button width={46} height={22} checked={checked} disabled={disabled} accessibleLabel={label} ref={props.ref}
            classes={styles.switch} onClick={() => onChange(!checked.value)}>
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOff}
                shown={computed(() => !checked.value)} />
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOn} shown={checked} />
        </Button>
    );
}
