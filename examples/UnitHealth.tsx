import { createElement, type StyleClass } from "@kumi/core";
import { useUnit, UnitHealth, UnitHealthText, type UnitHealthProps } from "kumi/ui";

interface TargetProps {
    readonly styles: Record<"hud" | "bar" | "label", StyleClass>;
}

export function TargetReadout({ styles }: TargetProps) {
    const target = useUnit("target");
    return (
        <div className={styles.hud} shown={target.visible}>
            <UnitHealth className={styles.bar} unit={target} smooth />
            <UnitHealthText className={styles.label} unit={target} format="percent" />
        </div>
    );
}

// A vertical alternative for a caller with a tall, narrow bar class.
export function CustomHealth({ unit, className, smooth }: Pick<UnitHealthProps, "unit" | "className" | "smooth">) {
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
