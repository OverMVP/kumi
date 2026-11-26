import type { RuntimeScope } from "@kumi/core";
import type { Texture } from "@kumi/wow";
import { emptyIcon } from "./actions";

export function bindActionIcon(scope: RuntimeScope, texture: Texture, read: (this: void) => number | undefined,
    play: (this: void) => void) {
    let previous: number | undefined;
    return scope.watchEffect(() => {
        const icon = read() ?? emptyIcon;
        if (icon !== emptyIcon) {
            texture.SetTexture(icon);
            texture.SetTexCoord(0.08, 0.92, 0.08, 0.92);
        }
        texture.SetShown(icon !== emptyIcon);
        if (previous !== undefined && previous !== icon) play();
        previous = icon;
    });
}
