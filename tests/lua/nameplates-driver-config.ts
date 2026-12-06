import { resolveNameplatesDriverConfig } from "../../wow/nameplates-driver-config";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

const defaults = resolveNameplatesDriverConfig({});
if (defaults.poolSize !== 40 || defaults.visibleLimit !== 40 || defaults.attachesPerFrame !== 2 || defaults.discoveryAttempts !== 3
    || defaults.slowRetryAttempt !== 4 || defaults.fastRetrySeconds !== 0.25 || defaults.slowRetrySeconds !== 1) {
    error("Nameplate driver defaults changed");
}

const limited = resolveNameplatesDriverConfig({ poolSize: 12, visibleLimit: 18, attachesPerFrame: 3,
    discoveryAttempts: 5, slowRetryAttempt: 6, fastRetrySeconds: 0.4, slowRetrySeconds: 1.5 });
if (limited.poolSize !== 12 || limited.visibleLimit !== 12 || limited.attachesPerFrame !== 3 || limited.discoveryAttempts !== 5
    || limited.slowRetryAttempt !== 6 || limited.fastRetrySeconds !== 0.4 || limited.slowRetrySeconds !== 1.5) {
    error("Nameplate driver overrides were not applied");
}

const invalid = resolveNameplatesDriverConfig({ poolSize: -1, attachesPerFrame: 0, discoveryAttempts: 0, slowRetrySeconds: -1 });
if (invalid.poolSize !== 40 || invalid.attachesPerFrame !== 2 || invalid.discoveryAttempts !== 3 || invalid.slowRetrySeconds !== 1) {
    error("Invalid nameplate limits or retries did not revert to their defaults");
}

print("nameplates-driver-config: defaults, overrides, visible cap, and invalid input");
