import type { ReadonlyRef, RuntimeScope } from "@kumi/core";
import { presets } from "@kumi/animation";
import { useAnimation } from "@kumi/wow";
import { artwork } from "../../../shared/ui/native-art";
import { emptyIcon } from "../api/actions";

const empty = artwork("Dot");

export function ActionIcon({ size, scope, read, reduced }: {
    size: number;
    scope: RuntimeScope;
    read(this: void): number | undefined;
    reduced?: ReadonlyRef<boolean>;
}) {
    const feedback = useAnimation(presets.popIn(), { motion: () => reduced?.value === true ? "reduced" : "full" });
    let stop: (() => void) | undefined;
    return <image width={size} height={size} src={empty} nativePixelSnap={false} ref={texture => {
        stop?.();
        stop = undefined;
        feedback.ref(texture);
        if (texture === undefined) return;
        let previous: number | undefined;
        const watched = scope.watchEffect(() => {
            const icon = read() ?? emptyIcon;
            if (icon !== emptyIcon) {
                texture.SetTexture(icon);
                texture.SetTexCoord(0.08, 0.92, 0.08, 0.92);
            }
            texture.SetShown(icon !== emptyIcon);
            if (previous !== undefined && previous !== icon) feedback.play();
            previous = icon;
        });
        if (watched.ok) stop = watched.value;
    }} />;
}
