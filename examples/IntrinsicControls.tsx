import { createElement, type StyleClass } from "@kumi/core";
import { computed, ref } from "@kumi/state";

interface DisplayProps {
    readonly styles: Record<"group" | "field" | "toggle" | "summary", StyleClass>;
}

// The caller supplies the CSS classes. The preview belongs to this instance.
export function IntrinsicControls({ styles }: DisplayProps) {
    const enabled = ref(true);
    const title = ref("Party");
    const scale = ref(100);
    const direction = ref("left");
    const disabled = computed(() => !enabled.value);
    const summary = computed(() => title.value + " · " + scale.value + "% · " + direction.value);

    return (
        <div className={styles.group}>
            <input type="checkbox" className={styles.toggle} label="Show preview" checked={enabled}
                onChange={value => { enabled.value = value; }} />
            <input className={styles.field} label="Panel name" value={title} disabled={disabled}
                onChange={value => { title.value = value; }} />
            <input type="range" className={styles.field} label="Scale" value={scale} disabled={disabled}
                min={50} max={150} step={5} onChange={value => { scale.value = value; }} />
            <select className={styles.field} label="Direction" value={direction} disabled={disabled}
                onChange={value => { direction.value = value; }}>
                <option value="left">Left</option>
                <option value="right">Right</option>
            </select>
            <span className={styles.summary} shown={enabled} value={summary} />
        </div>
    );
}
