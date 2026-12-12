export interface NameplatesDriverConfig {
    readonly poolSize?: number;
    readonly visibleLimit?: number;
    readonly attachesPerFrame?: number;
    readonly discoveryAttempts?: number;
    readonly slowRetryAttempt?: number;
    readonly fastRetrySeconds?: number;
    readonly slowRetrySeconds?: number;
}

export const defaultNameplatesDriverConfig = {
    poolSize: 40,
    attachesPerFrame: 2,
    discoveryAttempts: 3,
    slowRetryAttempt: 4,
    fastRetrySeconds: 0.25,
    slowRetrySeconds: 1,
} as const;

export function normalizeDriverInteger(this: void, value: number | undefined, min: number, fallback: number): number {
    return value !== undefined && Number.isFinite(value) && value >= min ? Math.floor(value) : fallback;
}

function retryDelay(value: number | undefined, fallback: number): number {
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function resolveNameplatesDriverConfig(this: void, config: NameplatesDriverConfig) {
    const defaults = defaultNameplatesDriverConfig;
    const poolSize = normalizeDriverInteger(config.poolSize, 0, defaults.poolSize);
    return {
        poolSize,
        visibleLimit: Math.min(poolSize, normalizeDriverInteger(config.visibleLimit, 0, poolSize)),
        attachesPerFrame: normalizeDriverInteger(config.attachesPerFrame, 1, defaults.attachesPerFrame),
        discoveryAttempts: normalizeDriverInteger(config.discoveryAttempts, 1, defaults.discoveryAttempts),
        slowRetryAttempt: normalizeDriverInteger(config.slowRetryAttempt, 2, defaults.slowRetryAttempt),
        fastRetrySeconds: retryDelay(config.fastRetrySeconds, defaults.fastRetrySeconds),
        slowRetrySeconds: retryDelay(config.slowRetrySeconds, defaults.slowRetrySeconds),
    };
}
