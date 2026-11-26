import type { ReadonlyRef, RuntimeScope } from "@kumi/core";
import { presets } from "@kumi/animation";
import { useAnimation } from "@kumi/wow";
import { artwork } from "../../../shared/api/native-art";
import { bindActionIcon } from "../api/action-icon";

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
        const watched = bindActionIcon(scope, texture, read, feedback.play);
        if (watched.ok) stop = watched.value;
    }} />;
}
