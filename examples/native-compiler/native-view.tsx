/** @jsx UI.createElement */
/** @jsxFrag UI.Fragment */
/// <reference path="../../src/jsx.d.ts" />
import * as UI from "../../src/elements";
import type { NativeImageLayer } from "../../src/images";
import { ref } from "../../src/reactivity";
import { createRuntime, type Runtime } from "../../src/runtime";
import type { Clock } from "../../src/scheduler";
import type { FontString, Frame } from "../../wow/frames";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

export function createViewRuntime(clock: Clock) {
    return createRuntime(clock, undefined, protect);
}

export function mountView(parent: Frame, runtime: Runtime, manual: boolean) {
    const title = ref("Presets");
    const visible = ref(true);
    let caption: FontString | undefined;
    const mounted = mountNative(parent, runtime, () => <frame style={{ display: "flex", width: 180, height: 70, padding: [4, 8] }}>
        <text value={title} shown={visible} width={90} height={15} ref={region => { caption = region; }} />
    </frame>, { cssFlow: true, bindings: manual ? "manual" : undefined });
    return { mounted, title, visible, caption: () => caption };
}

export function mountProtectedLayer(parent: Frame, runtime: Runtime) {
    return mountNative(parent, runtime, () => <frame />, { rootLayer: { strata: "DIALOG", level: 5 } });
}

export function mountInitialLayers(parent: Frame, runtime: Runtime) {
    const layers = ref<readonly NativeImageLayer[]>([{ source: "first.tga", x: 3, y: 5, width: 24, height: 20 }]);
    const mounted = mountNative(parent, runtime, () => <frame nativeImageLayers={layers}
        style={{ display: "flex", width: 120, height: 60 }}>
        <text value="Ready" width={40} height={12} />
    </frame>, { cssFlow: true, initialLayout: "sync" });
    return { mounted, layers };
}

export function mountManualText(parent: Frame, runtime: Runtime) {
    const note = ref("Selected");
    const sibling = ref("Unchanged");
    let flush: ((this: void) => void) | undefined;
    const mounted = mountNative(parent, runtime, () => <frame>
        <text part="selection-note" value={note} width={110} height={15} />
        <text value={sibling} width={100} height={15} />
    </frame>, {
        bindings: "manual",
        manualTextBindings: { part: "selection-note", capture: next => { flush = next; } },
    });
    return { mounted, note, sibling, flush: () => flush };
}
