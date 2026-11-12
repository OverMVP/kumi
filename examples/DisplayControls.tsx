import * as UI from "@kumi/core";
import { Box, Select, Slider, Switch } from "@kumi/ui";

export function DisplayControls({ scope }: { scope: UI.RuntimeScope }) {
    const enabled = UI.ref(true);
    const scale = UI.ref(100);
    const direction = UI.ref("left");
    const disabled = scope.computed(() => !enabled.value);

    return (
        <Box width={240} height={150}>
            <Switch label="Show panel" checked={enabled} onChange={value => { enabled.value = value; }}
                width={26} height={26} anchor={{ point: "TOPLEFT", y: -8 }} />
            <Slider label="Scale" value={scale} min={50} max={150} step={5} disabled={disabled}
                onChange={value => { scale.value = value; }} width={220} height={20} />
            <Select.Root label="Direction" value={direction} disabled={disabled}
                onChange={value => { direction.value = value; }} width={220} height={28} anchor={{ point: "BOTTOM", y: 12 }}>
                <Select.Trigger placeholder="Select a direction" />
                <Select.Content>
                    <Select.Item value="left" label="Left" />
                    <Select.Item value="right" label="Right" />
                </Select.Content>
            </Select.Root>
        </Box>
    );
}
