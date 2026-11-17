import { createElement, Fragment, type Binding, type NativeStyle } from "@kumi/core";

interface PanelProps {
    count: Binding<string>;
    onReset(this: void): void;
}

const styles = {
    panel: { width: 220, height: 112 },
    title: { fontSize: 18 },
    reset: { width: 90, height: 24 },
} satisfies Record<string, NativeStyle>;

export function Panel({ count, onReset }: PanelProps) {
    return (
        <box style={styles.panel}>
            <>
                <h2 style={styles.title} anchor={{ point: "TOP", y: -8 }}>Counter</h2>
                <text value={count} />
            </>
            <button key="reset" style={styles.reset} anchor={{ point: "BOTTOM", y: 8 }} onClick={onReset}>Reset</button>
        </box>
    );
}
