import { createSignalFactory as signalFactory } from "../../src/signal-kernel";
import { fail, map, ok } from "../../src/result";
import type { Frame } from "../../wow/frames";

interface Host {
    CreateFrame(this: void, kind: "Frame"): Pick<Frame, "CreateFontString" | "Hide">;
}

export function mountStatus<Dependency>(this: void, host: Host, initial: string,
    track: (this: void, dependency: Dependency) => void,
    notify: (this: void, dependency: Dependency) => void,
    makeDependency: (this: void) => Dependency) {
    const frame = host.CreateFrame("Frame");
    const caption = frame.CreateFontString(undefined, "OVERLAY");
    const makeRef = signalFactory(track, notify, makeDependency).create;
    const status = makeRef(initial);
    const state = { active: true };
    const format = map((value: string) => "Kumi: " + value);
    const paint = () => {
        const content = format(ok(status.value));
        if (content.ok) caption.SetText(content.value);
        return content;
    };
    const set = (next: string) => {
        if (state.active === false) return fail("Status panel disposed");
        if (status.value === next) return ok(next);
        status.value = next;
        return paint();
    };
    const dispose = () => {
        if (state.active === false) return;
        state.active = false;
        frame.Hide();
    };
    paint();
    return { set, dispose };
}
