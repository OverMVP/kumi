import type * as Core from "../src";
import type * as State from "../state";
import type * as Wow from "../wow";

type Absent<T extends never> = T;
type HasFactory = "createRuntime" | "createScope" | "createScheduler" | "createFrameScheduler" | "createModuleContainer" | "withReactiveScope";
export type NoCoreFactories = Absent<Extract<keyof typeof Core | keyof typeof State, HasFactory>>;
export type NoHostMounts = Absent<Extract<keyof typeof Wow, "mountNative" | "mountProtectedView" | "addonRuntime" | "frameDriver" | "createNativePanel">>;
export type NoHostControl = Absent<Extract<keyof Wow.AddonContext | keyof Wow.AddonStart<object>,
    "runtime" | "modules" | "dispose" | "driver">>;
export type NoManualClock = Absent<Extract<keyof Core.Lifetime["frameJobs"] | keyof NonNullable<Core.ScopedFrameJob["scheduler"]>,
    "step" | "queue" | "cancel" | "combatChanged">>;
export type NoContainerBindings = Absent<Extract<keyof Wow.AddonContext["features"], "bind" | "stores" | "dispose">>;
export type NoDevDriver = Absent<Extract<keyof NonNullable<Wow.AddonStartOptions["diagnostics"]>, "driver" | "start">>;
