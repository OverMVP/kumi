import type { Binding, ReadonlyRef } from "@kumi/core";
import { computed } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import { Button } from "./Button";
import { artwork } from "../api/native-art";

interface ToggleProps {
    label: string;
    checked: ReadonlyRef<boolean>;
    disabled?: Binding<boolean>;
    onChange(this: void, value: boolean): void;
}

export function Toggle({ label, checked, disabled, onChange }: ToggleProps) {
    return (
        <Button width={46} height={22} checked={checked} disabled={disabled} accessibleLabel={label}
            classes={styles.switch} onClick={() => onChange(!checked.value)}>
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOff}
                shown={computed(() => !checked.value)} />
            <image width={16} height={16} src={artwork("Dot")} nativePixelSnap={false} className={styles.switchOn} shown={checked} />
        </Button>
    );
}
