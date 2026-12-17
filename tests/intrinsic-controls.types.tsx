import { createElement } from "@kumi/core";

export function IntrinsicPropExamples() {
    // @ts-expect-error Checkbox state uses checked.
    const wrongCheckbox = <input type="checkbox" label="Visible" value="yes" />;
    // @ts-expect-error Slider values are numeric.
    const wrongRange = <input type="range" label="Scale" value="100" min={50} max={150} />;
    // @ts-expect-error The callback receives the field value.
    const wrongText = <input value="" onChange={(_value: number) => {}} />;
    return <box>{wrongCheckbox}{wrongRange}{wrongText}</box>;
}
