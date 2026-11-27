import { computed, type Binding, type NodeRef, type ReadonlyRef, type TextureCoordinates } from "@kumi/core";
import { presets } from "@kumi/animation";
import { useAnimation } from "@kumi/wow";
import { emptyIcon } from "../api/actions";

interface ActionIconProps {
    readonly size: Binding<number>;
    readonly reduced?: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"image">;
    read(this: void): number | undefined;
}

const ICON_CROP: TextureCoordinates = [0.08, 0.92, 0.08, 0.92];

export function ActionIcon(props: ActionIconProps) {
    const source = computed(() => {
        const icon = props.read();
        return icon === emptyIcon ? undefined : icon;
    });
    const shown = computed(() => {
        const icon = source.value;
        return icon.ok && icon.value !== undefined;
    });
    const feedback = useAnimation(presets.popIn(), { motion: () => props.reduced?.value === true ? "reduced" : "full" });
    return <texture width={props.size} height={props.size} src={source} shown={shown} texCoords={ICON_CROP}
        nativePixelSnap={false} ref={feedback.ref} nodeRef={props.ref} onSourceChange={() => { feedback.play(); }} />;
}
