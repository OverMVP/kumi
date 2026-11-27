import type { Binding, NodeRef } from "@kumi/core";
import { useFormContext } from "@kumi/form";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import type { Appearance } from "../../domain/appearance";
import { APPEARANCE_FIELDS } from "../../model/appearance-controls";
import { OrientationPicker } from "./OrientationPicker";
import { RangeSlider } from "./RangeSlider";
import { SwitchRow } from "./SwitchRow";

interface AppearanceFieldsProps {
    readonly disabled: Binding<boolean>;
    readonly ref?: NodeRef<"frame">;
}

export function AppearanceFields(props: AppearanceFieldsProps) {
    const form = useFormContext<Appearance>();
    if (!form.ok) throw new Error(form.reason);
    const { register } = form.value;
    return (
        <div className={styles.appearance} nodeRef={props.ref}>
            <RangeSlider {...register("count")} {...APPEARANCE_FIELDS.count} disabled={props.disabled} />
            <RangeSlider {...register("size")} {...APPEARANCE_FIELDS.size} disabled={props.disabled} />
            <RangeSlider {...register("opacity")} {...APPEARANCE_FIELDS.opacity} disabled={props.disabled} />
            <OrientationPicker {...register("vertical")} {...APPEARANCE_FIELDS.vertical} disabled={props.disabled} />
            <SwitchRow {...register("reducedMotion")} {...APPEARANCE_FIELDS.reducedMotion} disabled={props.disabled} />
        </div>
    );
}
