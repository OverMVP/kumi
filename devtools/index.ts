/**
 * Development tools for a Kumi addon: a timeline of frames, scheduler jobs and game events, a session recorder that finds
 * hitches, and the timers that feed them. Import it from the addon's `devEntry`, never from code the release build
 * reaches, so the release Lua bundle carries none of it. Marks and gauges that modules leave for a trace live in
 * `@kumi/wow` (`devMark`, `registerDevGauge`) and cost one comparison while nothing records.
 */
export { createFrameCapture } from "./frame-capture";
export { describeCombatMark, formatFrameReport, frameTime, spikeLabel } from "./frame-report";
export { createLiveWork, type LiveModuleCost, type LiveSpike, type LiveWorkOptions } from "./live-perf";
export { createHitchDetector, createSessionTrace, type SessionHooks } from "./session-trace";
export { createTimeline, longFrameMs, notableEventNames, rateEventNames, type TraceSnapshot, type TraceSpan, type TraceSummary } from "./timeline";
export { devTrace } from "./timing-trace";
export {
    spikeThresholdMs, type CaptureSummary, type CaptureTiming, type CombatMark, type FrameSpike, type FrameTimingContext, type TimedWork,
} from "./types";
