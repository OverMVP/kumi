# Development tools

Use `@kumi/devtools` to measure a particular interaction. Start with one action such as changing the target. Record the event, the work it queued and the resulting frame. A long frame alone cannot identify the cause.

## Wire it into the development entry

Replace the starter's development entry. Keep `src/app/main.ts` unchanged. The two files are alternative entry points. Importing `./main` here as well would start a second addon. Keep the same module and theme in both.

**`src/app/main.dev.ts`**

```ts
import { devTrace } from "@kumi/devtools";
import { startAddon } from "@kumi/wow";
import { AppModule } from "./app.module";
import { theme } from "./theme";

devTrace.beginStartup();
export const addon = devTrace.measureStartup("Starter registration", () =>
    startAddon(AppModule, { theme, diagnostics: devTrace }),
);
devTrace.stop();
export const sample = devTrace.summarize(true);
```

This measures synchronous registration. `sample.startup?.[0]` holds the phase label and `durationMs` for a development report. A successful registration can still be waiting for login. This sample stops immediately and does not include that wait, initial layout or rendering. It does not open a window or persist a trace.

Build the same target in both modes. The phase label belongs in the development Lua only. See [development entry](configuration.md#development-entry).

**`Terminal`**

```sh
npm run build -- --target forever --mode dev
npm run build -- --target forever --mode release
```

### Record beyond registration

For a longer recording, connect `devTrace.connect(events)` in the startup `prepare` callback. Pair `beginStartup()` or `start()` with `stop()`. A separate `traceOn(timeline)` session needs its own `traceOff()`. Take the work snapshot first. Register cleanup on the addon owner and stop on failed startup. See [the trace implementation](../devtools/timing-trace.ts) and [the session test](../tests/lua/devtools-session-trace.ts).

## What it records

| API | Use |
| --- | --- |
| `createTimeline()` | A ring of the last frames and spans (about 2000 each): frame time, combat, the Lua heap, jobs, notable events and counted event rates. `extract(...)` cuts a window around a moment and returns a `TraceSnapshot` of plain strings and numbers that a script can read back from SavedVariables. |
| `createHitchDetector()` | Learns the pace of the frames and flags the ones far above it. It ignores loading screens and does not let hitches move its pace. |
| `createSessionTrace(hooks)` | Keeps a long session: one row per second (merged in pairs when it grows), the worst hitches with what ran inside each, and a histogram. Stop it and take a `TraceSnapshot` and a text report. Pass `totals: timeline.totals` in the hooks to add the cost tables below. |
| `timeline.totals(kind, limit)` | What every job (`"job"`) and every measured event (`"event"`) cost over the whole recording, costliest first, as `label\|runs\|totalMs\|maxMs\|combatMs`. A span keeps only recent work and skips anything under a tenth of a millisecond; the totals count every run, so they show where the time goes between hitches. |
| `devTrace.traceOn(timeline)` and `traceOff()` | Feed the timeline from the driver and the event dispatcher. |
| `createFrameCapture`, `formatFrameReport`, `createLiveWork` | Short captures and live monitoring of spikes with their context, and the cost of each job and event over a short span. |

The [profiler adapter](../wow/profiler.ts) exposes several independent sources. `readClientFrameCosts` and `readLiveAddonCpu` depend on the client profiler. `readPreciseTimeMs()` reads the game clock and `readLuaHeapKib()` samples the Lua heap. `observeFrameDurations` samples elapsed time on the host frame. The latter three remain usable with profiling disabled. Heap growth includes other addons and garbage collection.

### Combat work in a development trace

`devTrace.traceOn` starts attribution for UNIT_HEALTH, UNIT_POWER_UPDATE, UNIT_AURA, PLAYER_TARGET_CHANGED and ACTIONBAR_UPDATE_COOLDOWN. Persist `devTrace.work()` before calling `traceOff`, or pass `work: devTrace.work` to `createSessionTrace`. The optional `work` field has one delimited row per observed event.

`event | deliveries | listeners | computed evaluations | effects | binding reads | applied bindings | layouts | geometry writes`

Counters accumulate from the start of recording. A coalesced job belongs to the first event that queued it. The scheduler carries attribution through deferred effects and layout jobs and forgets cancelled work. Two health events may produce one binding write. A binding can invoke several client methods, and direct client calls outside bindings are outside this count. No payloads or unit identities are recorded. The release compiler removes the guarded calls.

## Marks and gauges

During component or store setup, register a gauge for a value you already maintain. Use a fixed label and release it with its owner.

**`src/modules/target/model/diagnostics.ts`**

```ts
import { devBuild } from "@kumi/core";
import { devMark, onCleanup, registerDevGauge } from "@kumi/wow";

export function useTargetDiagnostics(visible: (this: void) => boolean) {
    if (devBuild) {
        devMark("target", "mounted");
        onCleanup(registerDevGauge("target", "visible", () => (visible() ? 1 : 0)));
    }
}
```

`devMark(source, label, first?, second?)` takes its values as arguments, so a call builds no string while no trace records. `registerDevGauge` registers a number that a session reads once per second. `setDevMarkSink` installs the sink that turns marks into spans: the addon's trace store sets it while a trace runs.

## Reading a trace

Start with the totals. A session's report says where job and event time went and how much of it fell in combat. A module that costs 5 ms a second all the time is a different problem from one that costs 300 ms a second in a boss fight, and no hitch list shows either. Compare the per-second job time in combat with a gauge such as the number of plates shown: a cost that jumps at a certain count points at work that grows faster than the count.

A frame that is long and has `app` high in the client's numbers is work outside the addon. A frame with Kumi jobs inside it points at the job by its label (`Update <view> view <n>`). A heap that falls across a frame says the collector ran. Keep a trace short around the moment you care about, or record a session and read its worst hitches.
