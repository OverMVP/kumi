# Development tools

### Combat work in a development trace

`devTrace.traceOn` starts attribution for UNIT_HEALTH, UNIT_POWER_UPDATE, UNIT_AURA, PLAYER_TARGET_CHANGED and ACTIONBAR_UPDATE_COOLDOWN. Persist `devTrace.work()` before calling `traceOff`, or pass `work: devTrace.work` to `createSessionTrace`. The optional `work` field has one delimited row per observed event.

`event | deliveries | listeners | computed evaluations | effects | binding reads | applied bindings | layouts | geometry writes`

Counters accumulate from the start of recording. A coalesced job belongs to the first event that queued it. The scheduler carries attribution through deferred effects and layout jobs and forgets cancelled work. Two health events may produce one binding write. A binding can invoke several client methods, and direct client calls outside bindings are outside this count. No payloads or unit identities are recorded. The release compiler removes the guarded calls.

`@kumi/devtools` records what an addon does frame by frame: scheduler jobs, game events, hitches and the Lua heap. It is a development tool. Import it from the addon's `devEntry` and from nothing the release build reaches, so the release Lua bundle carries none of it (see [Development entry](configuration.md#development-entry)). The package has no interface: an addon draws its own HUD and page over the numbers it returns.

## Wire it into the development entry

`devTrace` wraps the frame driver and the event dispatcher, so it has to be in place before the addon starts. The development entry passes the timing hooks to `startAddon`:

```ts
// src/app/main.dev.ts
import { devTrace } from "@kumi/devtools";
import { startAddon } from "@kumi/wow";
import { AppModule } from "./app.module";

devTrace.beginStartup();
const addon = devTrace.measureStartup("Kumi runtime", () => startAddon(AppModule, {
    diagnostics: devTrace,
    prepare: ({ events, scope }) => {
        devTrace.connect(events);
        scope.onDispose(devTrace.stop);
    },
}));
if (!addon.ok) devTrace.stop();
```

`measureStartup(label, run)` times a phase of the addon's own startup and returns what `run` returns, so an addon can wrap each phase it wants in the startup report. `connect(events)` gives `devTrace` the addon's event dispatcher.

While nothing records, the wrapped driver and the event timing do no work: the timers are off until a trace, a capture or a live monitor asks for them.

## What it records

| API | Use |
| --- | --- |
| `createTimeline()` | A ring of the last frames and spans (about 2000 each): frame time, combat, the Lua heap, jobs, notable events and counted event rates. `extract(...)` cuts a window around a moment and returns a `TraceSnapshot` of plain strings and numbers that a script can read back from SavedVariables. |
| `createHitchDetector()` | Learns the pace of the frames and flags the ones far above it. It ignores loading screens and does not let hitches move its pace. |
| `createSessionTrace(hooks)` | Keeps a long session: one row per second (merged in pairs when it grows), the worst hitches with what ran inside each, and a histogram. Stop it and take a `TraceSnapshot` and a text report. Pass `totals: timeline.totals` in the hooks to add the cost tables below. |
| `timeline.totals(kind, limit)` | What every job (`"job"`) and every measured event (`"event"`) cost over the whole recording, costliest first, as `label\|runs\|totalMs\|maxMs\|combatMs`. A span keeps only recent work and skips anything under a tenth of a millisecond; the totals count every run, so they show where the time goes between hitches. |
| `devTrace.traceOn(timeline)` and `traceOff()` | Feed the timeline from the driver and the event dispatcher. |
| `createFrameCapture`, `formatFrameReport`, `createLiveWork` | The older capture and live monitor: spikes with their context, and the cost of each job and event over a short span. |

The client profiler and the clocks are in `@kumi/wow`: `readClientFrameCosts(addon, plugins)` for the application, all addons, the named addon with its plugins and the costliest addons, `readLiveAddonCpu`, `readPreciseTimeMs`, `readLuaHeapKib` and `observeFrameDurations`. They return nothing while the client's profiler is off.

## Marks and gauges

Modules that a trace should explain leave marks and gauges through `@kumi/wow`. Both cost one comparison while nothing records, so they stay in release code.

```ts
import { devMark, registerDevGauge } from "@kumi/wow";

devMark("damage-meter", "panel mounted", windowId);
scope.onDispose(registerDevGauge("nameplates", "plates", () => shown.value));
```

`devMark(source, label, first?, second?)` takes its values as arguments, so a call builds no string while no trace records. `registerDevGauge` registers a number that a session reads once per second. `setDevMarkSink` installs the sink that turns marks into spans: the addon's trace store sets it while a trace runs.

## Reading a trace

Start with the totals. A session's report says where job and event time went and how much of it fell in combat. A module that costs 5 ms a second all the time is a different problem from one that costs 300 ms a second in a boss fight, and no hitch list shows either. Compare the per-second job time in combat with a gauge such as the number of plates shown: a cost that jumps at a certain count points at work that grows faster than the count.

A frame that is long and has `app` high in the client's numbers is work outside the addon. A frame with Kumi jobs inside it points at the job by its label (`Update <view> view <n>`). A heap that falls across a frame says the collector ran. Keep a trace short around the moment you care about, or record a session and read its worst hitches.
