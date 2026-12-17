import { createElement, type StyleClass } from "@kumi/core";
import { ref } from "@kumi/state";
import { ActionButton, Aura, Switch, useActionButtons, useUnitAuras } from "kumi/ui";

interface CombatProps {
    readonly styles: Record<"panel" | "slot" | "cover" | "toggle" | "auras", StyleClass>;
}

export function CombatParts({ styles }: CombatProps) {
    const buttons = useActionButtons();
    const action = buttons.useSlot(() => 1);
    const enabled = ref(true);
    const debuffs = useUnitAuras("player", {
        filter: "HARMFUL",
        limit: 3,
        size: 20,
        gap: 2,
        enabled: () => enabled.value,
        render: (aura) => <Aura.Icon aura={aura} className={styles.cover} />,
    });
    return (
        <div className={styles.panel}>
            <ActionButton.Root
                slot={1}
                anchor={{ point: "LEFT", x: 6 }}
                className={styles.slot}
                ariaLabel="Action slot 1"
            >
                <ActionButton.Icon action={action} className={styles.cover} />
                <ActionButton.Cooldown action={action} className={styles.cover} />
            </ActionButton.Root>
            <Switch.Root
                className={styles.toggle}
                checked={enabled}
                onChange={(value) => {
                    enabled.value = value;
                }}
            >
                <span value="Debuffs" />
            </Switch.Root>
            <Aura.List source={debuffs} className={styles.auras} />
        </div>
    );
}
