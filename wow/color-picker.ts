import { fail, type Result } from "../src/result";
import { copyRGB, type RGB } from "../utils/colors";
import { rawField } from "./lua-table";
import { api, isSecret, type LuaMultiReturn } from "./native";
import { protect } from "./protect";

type ColorChange = (this: void, value: RGB) => void;

export interface ColorPickerOptions {
    readonly value: Readonly<RGB>;
    readonly onChange: ColorChange;
    readonly onPreview?: ColorChange;
    /** Wait for acceptance before updating a bound native layout. Preview callbacks still follow the swatch. */
    readonly commitOnClose?: true;
}

interface NativeColorPicker {
    SetupColorPickerAndShow(this: object, options: {
        r: number;
        g: number;
        b: number;
        hasOpacity: false;
        swatchFunc: (this: void) => void;
        cancelFunc: (this: void) => void;
    }): void;
    GetColorRGB(this: object): LuaMultiReturn<RGB>;
    HookScript(this: object, script: "OnHide", callback: (this: void) => void): void;
}

interface ColorPick {
    readonly picker: NativeColorPicker;
    readonly initial: RGB;
    readonly onChange: ColorChange;
    readonly onPreview?: ColorChange;
    readonly commitOnClose?: true;
    pending?: RGB;
    timer?: ReturnType<typeof api.C_Timer.NewTimer>;
}

const quietSeconds = 0.15;
let hookedPicker: NativeColorPicker | undefined;
let activePick: ColorPick | undefined;
let opening = false;

function clearTimer(pick: ColorPick) {
    const timer = pick.timer;
    pick.timer = undefined;
    timer?.Cancel();
}

function flush(pick: ColorPick) {
    const pending = pick.pending;
    pick.pending = undefined;
    clearTimer(pick);
    if (pending !== undefined) pick.onChange(pending);
}

function discard(pick: ColorPick) {
    pick.pending = undefined;
    report(() => clearTimer(pick));
    report(() => pick.onPreview?.(copyRGB(pick.initial)));
    if (pick.commitOnClose !== true) report(() => pick.onChange(pick.initial));
}

function report(run: (this: void) => void) {
    const result = protect(run);
    if (!result.ok) api.geterrorhandler()(result.reason);
}

function close(picker: NativeColorPicker) {
    const pick = activePick;
    if (pick?.picker !== picker) return;
    activePick = undefined;
    report(() => flush(pick));
}

function preview(picker: NativeColorPicker) {
    const pick = activePick;
    if (pick?.picker !== picker) return;
    report(() => {
        const [red, green, blue] = picker.GetColorRGB();
        const color: RGB = [red, green, blue];
        pick.pending = color;
        clearTimer(pick);
        if (pick.commitOnClose !== true) {
            pick.timer = api.C_Timer.NewTimer(quietSeconds, () => {
                if (activePick !== pick || pick.pending !== color) return;
                pick.timer = undefined;
                report(() => flush(pick));
            });
        }
        pick.onPreview?.(copyRGB(color));
    });
}

function cancel(picker: NativeColorPicker) {
    const pick = activePick;
    if (pick?.picker !== picker) return;
    activePick = undefined;
    discard(pick);
}

export function openColorPicker(this: void, options: ColorPickerOptions): Result<void> {
    const { value, onChange, onPreview, commitOnClose } = options;
    const [red, green, blue] = value;
    const isChannel = (channel: number) => !isSecret(channel) && Number.isFinite(channel) && channel >= 0 && channel <= 1;
    if (!isChannel(red) || !isChannel(green) || !isChannel(blue)) {
        return fail("Color picker channels must be between 0 and 1");
    }
    if (opening) return fail("The color picker is already opening");

    const picker = rawField<NativeColorPicker>(api, "ColorPickerFrame");
    if (picker?.SetupColorPickerAndShow === undefined || picker.GetColorRGB === undefined || picker.HookScript === undefined) {
        return fail("The native color picker is unavailable");
    }

    opening = true;
    const result = protect(() => {
        const previous = activePick;
        activePick = undefined;
        if (previous !== undefined) {
            if (previous.commitOnClose === true) discard(previous);
            else flush(previous);
        }
        if (hookedPicker !== picker) {
            picker.HookScript("OnHide", () => close(picker));
            hookedPicker = picker;
        }
        picker.SetupColorPickerAndShow({
            r: red, g: green, b: blue,
            hasOpacity: false,
            swatchFunc: () => preview(picker),
            cancelFunc: () => cancel(picker),
        });
        // Native setup can invoke the swatch callback while setting the starting color.
        activePick = { picker, initial: [red, green, blue], onChange, onPreview, commitOnClose };
    });
    opening = false;
    return result;
}
