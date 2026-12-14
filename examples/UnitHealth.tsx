import { createElement } from "@kumi/core";
import { useUnit, UnitHealth, UnitHealthText, type UnitHealthProps } from "kumi/ui";

export function TargetReadout() {
    const unit = useUnit("target");
    return (
        <frame shown={unit.visible}>
            <UnitHealth unit={unit} smooth />
            <UnitHealthText unit={unit} format="percent" />
        </frame>
    );
}

/** Same native element and bindings, with direct access to every statusbar prop. */
export function CustomHealth({ unit, className, smooth }: UnitHealthProps) {
    return (
        <statusbar
            className={className}
            min={0}
            max={unit.maxHealth}
            value={unit.health}
            resetKey={unit.resetKey}
            smooth={smooth}
            orientation="VERTICAL"
        />
    );
}
