import { moduleInput } from "../src/module";
import type { EventApi, EventOptions, WoWEvent, WoWEventMap } from "./contract";

/** Bind a host's shared dispatcher before resolving modules with declared event handlers. */
export const moduleEvents = moduleInput<EventApi>("kumi/wow/module-events");

/** Build-time declaration of a module-scoped WoW event handler. */
export declare function OnEvent<Event extends WoWEvent>(event: Event, options?: Pick<EventOptions, "unit" | "units">):
    <Handler extends (this: object, ...payload: WoWEventMap[Event]) => void>(
        this: void, target: object, key: string | symbol, descriptor: TypedPropertyDescriptor<Handler>,
    ) => void;
