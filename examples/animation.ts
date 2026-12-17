import { presets } from "@kumi/animation";
import { watch } from "@kumi/state";
import { useAnimation, useAnimationWhile, useWindow } from "@kumi/wow";

const FADE = presets.fadeIn({ from: 0.4, duration: 0.18 });
const PULSE = presets.pulse({ high: 1, low: 0.5, duration: 0.9 });

export function usePanelMotion(visible: (this: void) => boolean) {
    const window = useWindow();
    const feedback = useAnimation(FADE);
    const indicator = useAnimationWhile(PULSE, () => window.isOpen && window.path === "/settings" && visible());
    watch(visible, () => {
        feedback.play();
    });
    return { feedback, indicator };
}
