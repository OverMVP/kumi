import { createElement, type RuntimeScope } from "@kumi/core";
import { ref } from "@kumi/state";

export function DisplayControls({ scope }: { scope: RuntimeScope }) {
    const enabled = ref(true);
    const scale = ref(100);
    const direction = ref("left");
    const disabled = scope.computed(() => !enabled.value);

    return (
        <div width={240} height={150}>
            <input type="checkbox" label="Show panel" checked={enabled} onChange={value => { enabled.value = value; }}
                width={26} height={26} anchor={{ point: "TOPLEFT", y: -8 }} />
            <input type="range" label="Scale" value={scale} min={50} max={150} step={5} disabled={disabled}
                onChange={value => { scale.value = value; }} width={220} height={20} />
            <select label="Direction" value={direction} disabled={disabled}
                onChange={value => { direction.value = value; }} width={220} height={28} anchor={{ point: "BOTTOM", y: 12 }}
                placeholder="Select a direction">
                <option value="left">Left</option>
                <option value="right">Right</option>
            </select>
        </div>
    );
}
