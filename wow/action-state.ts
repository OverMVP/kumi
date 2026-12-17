import type { NativeCooldown } from "../src/elements";
import { ref } from "../src/reactivity";
import type { ActionCount } from "./action-read";
interface Appearance {
    present: boolean;
    texture: number | undefined;
    label: string;
    flyout: boolean;
}

/** Keep the slot's identity together. Counts, tint and highlights change independently in combat. */
export class ActionButtonState {
    slot: number | undefined;
    dormant = true;
    spell: number | undefined;
    hasCharges: boolean | undefined;
    inventory = false;
    uncertain = false;
    private readonly appearance: Appearance = {
        present: false,
        texture: undefined,
        label: "",
        flyout: false,
    };
    private readonly cooldownValue = ref<NativeCooldown | undefined>(undefined);
    private readonly rechargeValue = ref<NativeCooldown | undefined>(undefined);
    private readonly appearanceRevision = ref(0);
    readonly count = ref<ActionCount>("");
    readonly usable = ref(true);
    readonly noResource = ref(false);
    readonly inRange = ref<boolean | undefined>(undefined);
    readonly proc = ref(false);
    readonly current = ref(false);

    get visual(): Readonly<Appearance> {
        this.appearanceRevision.value;
        return this.appearance;
    }

    get countText(): string {
        const value = this.count.value;
        return typeof value === "string" ? value : value.nativeText;
    }

    get cooldown(): NativeCooldown | undefined {
        return this.cooldownValue.value;
    }

    get recharge(): NativeCooldown | undefined {
        return this.rechargeValue.value;
    }

    clear(): void {
        this.setContents(false, undefined, "", false);
        this.setTimers(undefined, undefined);
        this.hasCharges = undefined;
        this.inventory = false;
        this.uncertain = false;
        this.count.value = "";
        this.current.value = false;
        this.proc.value = false;
        this.inRange.value = undefined;
        this.setUsability(true, false);
    }

    hasAction(): boolean {
        return this.appearance.present;
    }

    setContents(present: boolean, texture: number | undefined, label: string, flyout: boolean): void {
        const appearance = this.appearance;
        if (
            appearance.present === present &&
            appearance.texture === texture &&
            appearance.label === label &&
            appearance.flyout === flyout
        )
            return;
        appearance.present = present;
        appearance.texture = texture;
        appearance.label = label;
        appearance.flyout = flyout;
        this.appearanceRevision.value++;
    }

    setUsability(usable: boolean, noResource: boolean): void {
        this.usable.value = usable;
        this.noResource.value = noResource;
    }

    setChargeCapability(hasCharges: boolean | undefined): void {
        this.hasCharges = hasCharges;
        if (hasCharges === false) this.rechargeValue.value = undefined;
    }

    setTimers(cooldown: NativeCooldown | undefined, recharge: NativeCooldown | undefined): void {
        this.cooldownValue.value = cooldown;
        this.rechargeValue.value = recharge;
    }
}
