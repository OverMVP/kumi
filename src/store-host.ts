import { ownedArray, ownedMap, ownedWeakMap, type OwnedMap, type OwnedReadonlyArray } from "./owned-collections";
import type { ServiceToken } from "./providers";
import { fail, ok, protectLocalSetup, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import type { ScheduledStore, SchedulingPolicy } from "./scheduling";
import type { StoreStorage } from "./store-storage";

export type AnyStoreFactory = (this: void, owner?: RuntimeScope) => object;

export type Inject = (this: void, token: ServiceToken<object>) => Result<object>;
export type DefaultStorage = (this: void, id: string, defaults: Readonly<Record<string, unknown>>, perCharacter: boolean) =>
    StoreStorage<Record<string, unknown>> | undefined;

type Snapshot = Record<string, unknown>;
export interface StorePersistence {
    readonly pick: OwnedReadonlyArray<string>;
    readonly perCharacter?: boolean;
    readonly storage?: StoreStorage<Snapshot>;
}

interface StoreDefinition {
    readonly id: string;
    readonly setup: (this: void) => object;
    readonly persistence?: StorePersistence;
}

interface StoreSlot {
    readonly definition: StoreDefinition;
    store?: object;
}

interface Registration {
    readonly scheduling?: SchedulingPolicy;
    readonly owner: RuntimeScope;
    readonly resolve?: Inject;
}

/** @internal The stores of one addon: one instance per store ID, shared by every module and load-on-demand part. */
export interface StoreHost {
    readonly registrations: OwnedMap<StoreDefinition, Registration>;
    readonly instances: OwnedMap<string, StoreSlot>;
    readonly root: (this: void) => RuntimeScope | undefined;
    storage?: DefaultStorage;
}

const definitions = ownedWeakMap<AnyStoreFactory, StoreDefinition>();
let activeHost: StoreHost | undefined;

export function registerStore(this: void, factory: AnyStoreFactory, identity: StoreDefinition): void {
    definitions.set(factory, identity);
}

export function currentStoreHost(this: void) {
    return activeHost;
}

/** @internal Create the store host of a module container. */
export function createStoreHost(this: void, root: (this: void) => RuntimeScope | undefined): StoreHost {
    const host: StoreHost = { registrations: ownedMap(), instances: ownedMap(), root };
    activeHost = host;
    return host;
}

/** @internal Make the host current, for example when an addon starts. */
export function activateStoreHost(this: void, host: StoreHost): void {
    activeHost = host;
}

/** @internal Register and open a module's stores in the module scope. */
export function openModuleStores(this: void, host: StoreHost, moduleId: string, stores: OwnedReadonlyArray<AnyStoreFactory>,
    owner: RuntimeScope, resolve: Inject, selected?: readonly ScheduledStore[]): Result<void> {
    const chosen = ownedArray<StoreDefinition>();
    for (const factory of stores) {
        const definition = definitions.get(factory);
        if (definition === undefined) return fail("Module " + moduleId + ": stores accepts functions returned by defineStore");
        const other = host.registrations.get(definition);
        if (other !== undefined) return fail("Module " + moduleId + ": store " + definition.id + " is already provided by another module");
        chosen.push(definition);
    }
    for (const definition of chosen) host.registrations.set(definition, { owner, resolve });
    if (selected !== undefined) {
        for (const entry of selected as OwnedReadonlyArray<ScheduledStore>) {
            const definition = definitions.get(entry.store);
            if (definition === undefined || host.registrations.get(definition)?.owner !== owner) {
                for (const local of chosen) host.registrations.delete(local);
                return fail("Module " + moduleId + ": scheduleStore requires a store declared in this module");
            }
            host.registrations.set(definition, { owner, resolve, scheduling: entry.policy });
        }
    }
    const released = owner.onDispose(() => {
        for (const definition of chosen) host.registrations.delete(definition);
    });
    if (!released.ok) return released;
    activeHost = host;
    for (const factory of stores) {
        const opened = protectLocalSetup(factory);
        if (!opened.ok) return fail("Module " + moduleId + ": " + opened.reason);
    }
    return ok(undefined);
}

export type { StoreDefinition, StoreSlot };
