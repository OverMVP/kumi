import { createModuleContainer } from "../src/module";
import { Inject, Injectable, Module, ModuleType, defineModule, moduleInput, moduleScope, type Lifetime } from "@kumi/core";

const Host = moduleInput<{ now(this: void): number }>("tests/host");
const Clock = defineModule({
    id: "tests/clock",
    imports: () => ({ host: Host }),
    providers: ({ services }) => ({ now: services.host.now, internalOffset: 5 }),
    exports: ({ now }) => ({ now }),
});

const Timer = defineModule({
    id: "tests/timer",
    imports: () => ({ clock: Clock }),
    providers: ({ services }) => {
        // @ts-expect-error Private providers are outside the imported module's public API.
        const offset: undefined = services.clock.internalOffset;
        // @ts-expect-error Transitive imports require an explicit re-export or direct import.
        const host: undefined = services.host;
        return { remaining: (end: number) => end - services.clock.now(), offset, host };
    },
    exports: ({ remaining }) => ({ remaining }),
});

const modules = createModuleContainer();
modules.bind(Host, { now: () => 0 });
// @ts-expect-error Host inputs are checked against the token's service type.
modules.bind(Host, { now: () => "now" });
const timer = modules.resolve(Timer);
if (timer.ok) {
    timer.value.remaining(10);
    // @ts-expect-error Public exports are read-only.
    timer.value.remaining = () => 0;
}


class ScopeDependency {}

@Injectable()
class ScopedService {
    constructor(readonly dependency: ScopeDependency, @Inject(moduleScope) readonly scope: Lifetime) {}
}

const scopedMetadata = {
    id: "tests/scoped-service",
    providers: [ScopeDependency, ScopedService],
    exports: { service: ScopedService },
} as const;

@Module(scopedMetadata)
class ScopedModule extends ModuleType<typeof scopedMetadata> {}

const scoped = modules.resolve(ScopedModule);
if (scoped.ok) scoped.value.service.scope.isActive();

@Module({ id: "tests/inline", providers: [ScopeDependency], exports: {} })
class PrivateModule extends ModuleType {}

const privateModule = modules.resolve(PrivateModule);
if (privateModule.ok) {
    // @ts-expect-error Inline modules do not expose their private providers.
    privateModule.value.service;
}

// @ts-expect-error ModuleType must declare nonempty service exports.
@Module({ id: "tests/missing-contract", providers: [ScopeDependency], exports: { service: ScopeDependency } })
class MissingContractModule extends ModuleType {}

@Module({
    id: "tests/invalid-manifest",
    providers: [],
    exports: {},
    // @ts-expect-error Manifest keys are checked at the decorator.
    view: [],
})
class InvalidManifestModule extends ModuleType {}

@Module({ id: "tests/plain" })
class PlainModule {}

@Module({ id: "tests/composition", imports: [PlainModule, ScopedModule], providers: [ScopeDependency] })
class CompositionModule {}

// @ts-expect-error Explicit type arguments cannot add services to a plain module.
modules.resolve<{ service: ScopeDependency }>(PlainModule);
const plain = modules.resolve(CompositionModule);
if (plain.ok) {
    // @ts-expect-error Imported services are not implicitly re-exported.
    plain.value.service;
}
@Module({ id: "tests/legacy-base" })
class LegacyBase extends ModuleType {}
modules.resolve(LegacyBase);

// @ts-expect-error A plain class cannot infer an instance surface from decorator metadata.
@Module(scopedMetadata)
class UntypedExports {}
