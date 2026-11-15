import { Module, ModuleType, createModuleContainer, defineModule, moduleInput, moduleScope, provide, serviceToken, type RuntimeScope } from "../src";

const Source = serviceToken<{ read(): number }>("source");
const PrivateOffset = serviceToken<{ amount: number }>("private offset");
const Clock = serviceToken<{ seconds(): number }>("clock");

const ClockModule = defineModule({
    id: "tests/providers/clock",
    imports: () => ({}),
    providers: () => [
        provide(Source, { useValue: { read: () => 120 } }),
        provide(PrivateOffset, { useValue: { amount: 5 } }),
        provide(Clock, {
            inject: [Source, PrivateOffset],
            useFactory: (source, offset) => ({ seconds: () => source.read() + offset.amount }),
        }),
    ],
    exports: { clock: Clock },
});

const Timer = serviceToken<{ endsAt(duration: number): number }>("timer");
const TimerModule = defineModule({
    id: "tests/providers/timer",
    imports: () => ({ time: ClockModule }),
    providers: ({ services }) => [
        provide(Timer, {
            inject: [],
            useFactory: () => ({
                endsAt: duration => duration + services.time.clock.seconds(),
            }),
        }),
    ],
    exports: { timer: Timer },
});

const result = createModuleContainer().resolve(TimerModule);
if (result.ok) {
    const endsAt: number = result.value.timer.endsAt(10);
    // @ts-expect-error Imports are private unless explicitly exported.
    const time = result.value.time;
}

const clock = createModuleContainer().resolve(ClockModule);
if (clock.ok) {
    // @ts-expect-error A local provider is invisible unless exported.
    const offset = clock.value.privateOffset;
}

// @ts-expect-error A value provider must match its token's service contract.
provide(PrivateOffset, { useValue: { amount: "5" } });

const LegacyInput = moduleInput<{ now(): number }>("tests/providers/legacy");
defineModule({
    id: "tests/providers/invalid",
    imports: () => ({ host: LegacyInput }),
    providers: () => [],
    // @ts-expect-error Service module imports must be modules. Inject a host input into a local provider.
    exports: { timer: Timer },
});

const OffsetModule = defineModule({
    id: "tests/providers/offset",
    imports: [ClockModule],
    providers: [
        { provide: Timer, inject: [Clock], useFactory: (clock: { seconds(): number }) => ({
            endsAt: (duration: number) => clock.seconds() + duration,
        }) },
    ],
    exports: { timer: Timer },
});

const ClassTimer = serviceToken<TestTimer>("class timer");

class TestTimer {
    constructor(private readonly timer: { endsAt(duration: number): number }) {}
    start() { return this.timer.endsAt(5); }
}

const Timers = defineModule({
    id: "tests/providers/timers",
    imports: [OffsetModule],
    providers: [{ provide: ClassTimer, inject: [Timer], useClass: TestTimer }],
    exports: { timer: ClassTimer },
});

const timers = createModuleContainer().resolve(Timers);
if (timers.ok) {
    const end: number = timers.value.timer.start();
    // @ts-expect-error Transitive providers must be explicitly exported.
    timers.value.clock.seconds();
}

defineModule({
    id: "tests/providers/wrong-value",
    providers: [{ provide: PrivateOffset, useValue: { amount: "wrong" } }],
    // @ts-expect-error The value must satisfy the token.
    exports: {},
});

defineModule({
    id: "tests/providers/wrong-dependency",
    providers: [{ provide: Clock, inject: [PrivateOffset], useFactory: (source: { read(): number }) => ({ seconds: source.read }) }],
    // @ts-expect-error A factory must accept the service declared in inject.
    exports: {},
});

defineModule({
    id: "tests/providers/wrong-class",
    providers: [{ provide: ClassTimer, inject: [Clock], useClass: TestTimer }],
    // @ts-expect-error A constructor must accept the service declared in inject.
    exports: {},
});

class TestClassClock {
    seconds() { return 120; }
}

class InjectedClassTimer {
    constructor(private readonly clock: TestClassClock) {}
    endsAt(duration: number) { return this.clock.seconds() + duration; }
}

const classMetadata = {
    id: "tests/providers/class-clock",
    providers: [TestClassClock],
    exports: { clock: TestClassClock },
} as const;

@Module(classMetadata)
class TestClassClockModule extends ModuleType<typeof classMetadata> {}

const classConsumerMetadata = {
    id: "tests/providers/class-timer",
    imports: [TestClassClockModule],
    providers: [{ provide: InjectedClassTimer, inject: [TestClassClock], useClass: InjectedClassTimer }],
    exports: { timer: InjectedClassTimer },
} as const;

@Module(classConsumerMetadata)
class InjectedClassTimerModule extends ModuleType<typeof classConsumerMetadata> {}

const classTimer = createModuleContainer().resolve(InjectedClassTimerModule);
if (classTimer.ok) {
    const endsAt: number = classTimer.value.timer.endsAt(10);
    // @ts-expect-error Importing a class provider does not re-export it.
    classTimer.value.clock.seconds();
}

const requiredConstructor = {
    id: "tests/providers/required-constructor",
    providers: [InjectedClassTimer],
    exports: { timer: InjectedClassTimer },
} as const;

// @ts-expect-error A required constructor argument needs explicit inject.
@Module(requiredConstructor)
class MissingConstructorDependencyModule extends ModuleType<typeof requiredConstructor> {}

// @ts-expect-error A class token requires a compatible service instance.
provide(TestClassClock, { useValue: {} });

const Scoped = serviceToken<{ scope: RuntimeScope }>("scoped service");
provide(Scoped, { inject: [moduleScope], useFactory: scope => ({ scope }) });

// @ts-expect-error The module scope is an injected token, not a module or a host input.
createModuleContainer().resolve(moduleScope);
