import { createElement, ref } from "@kumi/core";
import { ActionButton, Aura, Switch, UnitHealth, useUnit, useUnitAuras } from "kumi/ui";

/** Mount inside a module view with the application's styles and placement. */
export function CombatParts() {
    const player = useUnit("player");
    const enabled = ref(true);
    const auras = useUnitAuras(() => "player", {
        filter: "HARMFUL", limit: 3, size: 20,
        enabled: () => enabled.value,
        render: aura => <Aura.Icon aura={aura} />,
    });
    return <div>
        <UnitHealth unit={player} width={160} height={16} />
        <Aura.List source={auras} />
        <ActionButton.Root slot={1} width={32} height={32} />
        <Switch.Root checked={enabled} onChange={value => { enabled.value = value; }} />
    </div>;
}
