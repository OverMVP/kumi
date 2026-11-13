import * as UI from "@kumi/core";

export function IntrinsicControls() {
    const enabled = UI.ref(true);
    const query = UI.ref("");
    const scale = UI.ref(100);
    const direction = UI.ref("left");

    return (
        <box width={240} height={156}>
            <h2 anchor={{ point: "TOP" }}>Display</h2>
            <input type="search" label="Filter" placeholder="Filter widgets" value={query}
                onChange={value => { query.value = value; }} width={200} height={24} anchor={{ point: "TOP", y: -30 }} />
            <input type="checkbox" label="Show panel" checked={enabled}
                onChange={value => { enabled.value = value; }} width={24} height={24} anchor={{ point: "TOPLEFT", x: 20, y: -62 }} />
            <input type="range" label="Scale" value={scale} min={50} max={150} step={5}
                onChange={value => { scale.value = value; }} width={200} height={16} anchor={{ point: "BOTTOM", y: 34 }} />
            <select label="Direction" value={direction} onChange={value => { direction.value = value; }}
                width={200} height={28} anchor={{ point: "BOTTOM" }}>
                <option value="left">Left</option>
                <option value="right">Right</option>
            </select>
        </box>
    );
}

export function IntrinsicPropExamples() {
    // @ts-expect-error Checkbox state uses checked.
    const wrongCheckbox = <input type="checkbox" label="Visible" value="yes" />;
    // @ts-expect-error Slider values are numeric.
    const wrongRange = <input type="range" label="Scale" value="100" min={50} max={150} />;
    // @ts-expect-error The callback receives the field value.
    const wrongText = <input value="" onChange={(_value: number) => {}} />;
    return <box>{wrongCheckbox}{wrongRange}{wrongText}</box>;
}
