export type Timing = "linear" | "ease-in" | "ease-out" | "ease-in-out" | ((this: void, progress: number) => number);

export interface TransitionOptions {
    duration?: number;
    enter?: "fade-in" | "none";
    exit?: "fade-out" | "none";
    enterOffset?: number;
    exitOffset?: number;
    timing?: Timing;
}

export function transitionProgress(timing: Timing | undefined, progress: number) {
    if (typeof timing === "function") return timing(progress);
    if (timing === "ease-in") return progress * progress;
    if (timing === "ease-in-out") return progress * progress * (3 - 2 * progress);
    if (timing === "linear") return progress;
    return 1 - (1 - progress) * (1 - progress);
}
