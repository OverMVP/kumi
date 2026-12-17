const timings = { linear: "linear", "ease-in": "in", "ease-out": "out", "ease-in-out": "inOut" };
function seconds(value) {
    const time = /^(\d*\.?\d+)(ms|s)$/.exec(value);
    return time ? Number(time[1]) / (time[2] === "ms" ? 1000 : 1) : 0;
}

export function track(field) {
    const { prop, value } = field;
    if (prop === "opacity" && /^(?:0|0?\.\d+|1(?:\.0+)?)$/.test(value)) return Number(value);
    if (prop === "rotate" && /^-?\d*\.?\d+deg$/.test(value)) return parseFloat(value);
    if (prop === "scale" && /^\d*\.?\d+$/.test(value) && Number(value) > 0) return Number(value);
    if (prop === "translate" && /^-?\d*\.?\d+px\s+-?\d*\.?\d+px$/.test(value)) return value.split(/\s+/).map(parseFloat);
    throw field.error("Unsupported native keyframe value");
}

export function readFrames(node) {
    const frames = [];
    for (const rule of node.nodes) {
        if (rule.type === "comment") continue;
        const t = rule.selector === "from" ? 0 : rule.selector === "to" ? 1 :
            /^\d*\.?\d+%$/.test(rule.selector) ? parseFloat(rule.selector) / 100 : NaN;
        if (!(t >= 0 && t <= 1)) throw rule.error("Expected from, to or percentage");
        const values = {};
        for (const field of rule.nodes) if (field.type !== "comment") values[field.prop] = track(field);
        frames.push({ t, values });
    }
    frames.sort((a, b) => a.t - b.t);
    const first = frames[0]?.values;
    if (frames[0]?.t !== 0 || frames.at(-1)?.t !== 1 || !Object.keys(first).length
        || frames.some(({ t, values }, i) => (i && frames[i - 1].t === t) || Object.keys(first).length !== Object.keys(values).length
            || Object.keys(first).some(k => values[k] === undefined))) throw node.error("Define the same tracks from 0% through 100%");
    if ((first.rotate ?? 0) !== 0 || first.translate?.some(n => n !== 0)) throw node.error("Native translation and rotation start at zero");
    return frames;
}

export function readMotion(contents, definitions) {
    const result = {};
    const transition = contents.get("transition");
    if (transition) {
        contents.delete("transition");
        const channels = {};
        for (const item of transition.value.split(",")) {
            const [channel, time, timing = "ease-out", extra] = item.trim().split(/\s+/);
            const duration = seconds(time);
            if (!["color", "background-color", "border-color", "opacity", "visibility"].includes(channel)
                || !duration || !Object.hasOwn(timings, timing) || extra) throw transition.error("Invalid native transition");
            channels[channel] = { duration, timing };
        }
        result.transitions = channels;
    }
    const animation = contents.get("animation");
    if (!animation) return result;
    contents.delete("animation");
    const book = /^flipbook\((\d+)\s+(\d+)\s+(\d+)\)\s+(\S+)(?:\s+(infinite))?$/.exec(animation.value);
    if (book) {
        const [rows, columns, frames] = book.slice(1, 4).map(Number);
        const duration = seconds(book[4]);
        if (!rows || !columns || !frames || frames > rows * columns || !duration) throw animation.error("Invalid flipbook dimensions or duration");
        result.animation = { steps: [{ flipbook: { rows, columns, frames }, duration, ease: "linear" }], loop: book[5] ? "repeat" : undefined };
        return result;
    }
    const [name, time, ...options] = animation.value.split(/\s+/);
    const frames = definitions.get(name);
    const duration = seconds(time);
    const ease = Object.hasOwn(timings, options[0]) ? timings[options.shift()] : "linear";
    const loop = options[0] === "infinite" ? (options[1] === "alternate" ? "bounce" : "repeat") : undefined;
    if (!frames || !duration || options.length !== (loop === "bounce" ? 2 : loop ? 1 : 0)) throw animation.error("Invalid local animation");
    const steps = [];
    for (let i = 1; i < frames.length; ++i) {
        const a = frames[i-1], b = frames[i];
        for (const [key, to] of Object.entries(b.values)) {
            const from = a.values[key];
            const step = { at: a.t * duration, duration: b.t * duration - a.t * duration, ease };
            if (key === "opacity") step.alpha = [from, to];
            if (key === "rotate") step.rotate = from - to;
            if (key === "scale") step.scale = [from, to];
            if (key === "translate") step.move = [to[0] - from[0], from[1] - to[1]];
            steps.push(step);
        }
    }
    result.animation = { steps, loop };
    return result;
}
