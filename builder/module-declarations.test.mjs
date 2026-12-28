import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";
import { transformModuleDeclarations, viteModuleDeclarations } from "./module-declarations.mjs";

const load = createRequire(import.meta.url);
const ts = load("typescript");

test("store scheduling keeps static module metadata and the runtime import", () => {
    const lower = (schedule, source = "@kumi/core") => transformModuleDeclarations(ts, "raid.ts", `
        import { Module, ModuleType } from "@kumi/core";
        import { scheduleStore as useBudget } from "${source}";
        @Module({ id: "raid", stores: [useRaid], scheduling: { stores: [${schedule}] }, providers: [], exports: {} })
        class Raid extends ModuleType {}
    `);
    const output = lower("useBudget(useRaid, hud.raid)");
    assert.match(output, /scheduleStore as useBudget/);
    assert.match(output, /useBudget\(useRaid, hud.raid\)/);
    assert.throws(() => lower("useBudget(useRaid, readPolicy())"), /Use literals or named references/);
    assert.throws(() => lower("useBudget(useRaid, hud.raid)", "./other"), /Use literals or named references/);
});
const core = `
declare module "@kumi/core" {
    export interface Lifetime { readonly scope: true }
    export const moduleScope: { readonly name: "module scope" };
    export function Module(metadata: unknown): ClassDecorator;
    export class ModuleType<T = { exports: {} }> {}
    export function Injectable(): ClassDecorator;
    export function Inject(token: object): ParameterDecorator;
    export function defineModule<Metadata>(metadata: Metadata): Metadata;
    export type Result<Value> = { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly reason: string };
    export interface ServiceToken<Value extends object> { readonly name: string; readonly valueType?: Value }
    export type ResolveProviderInput = <Value extends object>(this: void, token: ServiceToken<Value>) => Result<Value>;
}
declare module "@kumi/wow" {
    import type { Result, Lifetime, ServiceToken } from "@kumi/core";
    export interface WoWEventMap {
        PLAYER_LOGIN: [];
        UNIT_AURA: [unit: string, update: { readonly full: boolean }];
        UNIT_FLAGS: [unit: string, flags?: string];
    }
    interface Filters { unit?: string; units?: string[] }
    interface Events {
        on<E extends keyof WoWEventMap>(this: void, scope: Lifetime, event: E,
            handler: (this: void, ...payload: WoWEventMap[E]) => void, filters?: Filters): Result<() => void>;
    }
    export const moduleEvents: ServiceToken<Events>;
    export function OnEvent<E extends keyof WoWEventMap>(event: E, filters?: Filters): MethodDecorator;
}
`;
const controls = 'import { Injectable, Inject, Module, ModuleType, moduleScope, type Lifetime } from "@kumi/core";';
const ending = 'const metadata = { id: "fixture", providers: [Service], exports: { service: Service } } as const;\n'
    + '@Module(metadata)\nexport class Fixture extends ModuleType<typeof metadata> {}\n';

function fixture(sources, experimentalDecorators = true, compilerOptions = {}) {
    const path = name => resolve("virtual-module-declarations", name).replaceAll("\\", "/");
    const files = new Map(Object.entries({ "core.d.ts": core, ...sources }).map(([name, data]) => [path(name), data]));
    const output = new Map();
    const options = {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        experimentalDecorators,
        strict: true,
        types: [],
        ...compilerOptions,
    };
    const host = ts.createCompilerHost(options);
    const readFile = host.readFile;
    const fileExists = host.fileExists;
    const directoryExists = host.directoryExists;
    const getSourceFile = host.getSourceFile;
    host.fileExists = name => files.has(name) || fileExists(name);
    host.directoryExists = name => [...files.keys()].some(file => file.startsWith(name + "/")) || directoryExists(name);
    host.readFile = name => files.get(name) ?? readFile(name);
    host.getSourceFile = (name, languageVersion, ...args) => {
        const source = files.get(name);
        return source === undefined ? getSourceFile(name, languageVersion, ...args) : ts.createSourceFile(name, source, languageVersion, true);
    };
    host.writeFile = (name, data) => output.set(name, data);
    const program = ts.createProgram([...files.keys()], options, host);
    return {
        path, program, output,
        transform: name => transformModuleDeclarations(ts, path(name), sources[name], { program, rejectUnknown: true }),
        emit() {
            const diagnostics = ts.getPreEmitDiagnostics(program);
            assert.equal(diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, "\n")).join("\n"), "");
            assert.equal(program.emit().emitSkipped, false);
        },
    };
}

test("lowers constructor dependencies and retains a class import previously used only as a type", () => {
    const source = `
import { Module as Define, ModuleType as Base, Injectable as ServiceClass, Inject as Use, moduleScope as scopeToken, type Lifetime } from "@kumi/core";
import { Store as LoadedStore } from "./store";
@ServiceClass()
export class Service {
    constructor(readonly store: LoadedStore, @Use(scopeToken) readonly scope: Lifetime) {}
}
const providers = [Service] as const;
const metadata = { id: "fixture", providers, exports: { service: Service } } as const;
@Define(metadata)
export class Fixture extends Base<typeof metadata> {}
`;
    const store = "export class Store {}";
    const original = fixture({ "fixture.ts": source, "store.ts": store });
    original.emit();
    assert.doesNotMatch(original.output.get(original.path("fixture.js")), /from "\.\/store"/);
    const lowered = original.transform("fixture.ts");
    assert.match(lowered, /providers = \[\{ provide: Service, inject: \[LoadedStore, scopeToken\], useClass: Service \}\] as const/);
    assert.match(lowered, /export const Fixture = __kumiDefineModule\(metadata\)/);
    assert.doesNotMatch(lowered, /lifecycle|moduleEvents/);
    assert.doesNotMatch(lowered, /@(?:ServiceClass|Use|Define)|import \{[^}]*\b(?:Inject|Injectable|ModuleType)\b/);
    assert.equal(lowered.split("\n").length, source.split("\n").length);
    const checked = fixture({ "fixture.ts": lowered, "store.ts": store }, false);
    checked.emit();
    assert.match(checked.output.get(checked.path("fixture.js")), /import \{ Store as LoadedStore \} from ".\/store"/);
});

test("resolves cross-file classes in the module and copies an existing proven package binding without a collision", () => {
    const consumer = `
import { Module, ModuleType } from "@kumi/core";
import { RuntimeService as Service } from "./service";
import { Store as ProviderStore } from "./store";
const moduleScope = { name: "local" };
const metadata = { id: "module", providers: [ProviderStore, Service], exports: { service: Service } } as const;
@Module(metadata)
export class Fixture extends ModuleType<typeof metadata> {}
`;
    const service = `
import { Injectable, Inject, moduleScope, type Lifetime } from "@kumi/core";
import { Store } from "./store";
@Injectable()
export class RuntimeService {
    constructor(readonly store: Store, @Inject(moduleScope) readonly scope: Lifetime) {}
}
`;
    const store = "export class Store {}";
    const original = fixture({ "module.ts": consumer, "service.ts": service, "store.ts": store });
    const loweredModule = original.transform("module.ts");
    const loweredService = original.transform("service.ts");
    assert.match(loweredModule, /import \{ moduleScope as (__kumi_moduleScope) \} from "@kumi\/core"/);
    assert.match(loweredModule, /\{ provide: Service, inject: \[ProviderStore, __kumi_moduleScope\], useClass: Service \}/);
    assert.doesNotMatch(loweredService, /\b(?:Inject|Injectable)\b|@(?:Inject|Injectable)/);
    fixture({ "module.ts": loweredModule, "service.ts": loweredService, "store.ts": store }, false).emit();

    const missing = fixture({ "module.ts": consumer.replace('import { Store as ProviderStore } from "./store";', "")
        .replace("[ProviderStore, Service]", "[Service]"), "service.ts": service, "store.ts": store });
    assert.throws(() => missing.transform("module.ts"), {
        message: missing.path("service.ts") + ":6:17: Import a runtime binding for 'Store' in the module that provides this class",
    });
});

test("reports a type-only named import and a type-only re-export at the constructor parameter", () => {
    const service = 'class Holder {}\n@Injectable()\nclass Service {\n    constructor(readonly store: Store) {}\n}\n';
    for (const typeOnly of [
        ['import type { Store } from "./store";', undefined],
        ['import { Store } from "./types";', 'export type { Store } from "./store";'],
        ['import { Store } from "./types";', 'export type * from "./store";'],
    ]) {
        const [importStatement, reexport] = typeOnly;
        const original = fixture({ "fixture.ts": controls + "\n" + importStatement + "\n" + service + ending,
            "store.ts": "export class Store {}", ...(reexport === undefined ? {} : { "types.ts": reexport }) });
        assert.throws(() => original.transform("fixture.ts"), {
            message: original.path("fixture.ts") + ":6:17: Cannot infer a concrete class value for this constructor parameter. Use @Inject(token)",
        });
    }
});

test("requires explicit tokens for erased, nonconcrete and ambiguous parameter types", () => {
    for (const parameter of ["value: Lifetime", "value: Abstract", "value: GenericStore<number>", "value: GenericStore",
        "value: Store | undefined", "value?: Store", "value: Store = new Store()"]) {
        const source = controls + "\nabstract class Abstract {}\nclass Store {} class GenericStore<T = unknown> {}\n"
            + "@Injectable()\nclass Service { constructor(" + parameter + ") {} }\n" + ending;
        const original = fixture({ "fixture.ts": source });
        assert.throws(() => original.transform("fixture.ts"), /fixture\.ts:5:29: Cannot infer a concrete class value.*@Inject\(token\)/);
        const explicit = fixture({ "fixture.ts": source.replace("constructor(", "constructor(@Inject(moduleScope) ") });
        assert.match(explicit.transform("fixture.ts"), /inject: \[moduleScope\]/);
    }
});

test("lowers an empty injectable constructor and preserves an undecorated no-argument provider", () => {
    const source = controls + "\n@Injectable()\nclass Service {}\nclass Ordinary {}\n"
        + '@Module({ id: "fixture", providers: [Service, Ordinary], exports: { service: Service } })\n'
        + 'export class Fixture extends ModuleType<{ exports: { service: typeof Service } }> {}';
    const original = fixture({ "fixture.ts": source });
    assert.match(original.transform("fixture.ts"), /providers: \[\{ provide: Service, inject: \[\], useClass: Service \}, Ordinary\]/);
    const required = fixture({ "fixture.ts": source.replace("class Ordinary {}", "class Ordinary { constructor(scope: Lifetime) {} }") });
    assert.throws(() => required.transform("fixture.ts"),
        /A bare provider with constructor dependencies requires @Injectable\(\) or an explicit provider declaration/);

    const inherited = fixture({ "fixture.ts": source.replace("@Injectable()\nclass Service {}",
        "class Base { constructor(scope: Lifetime) {} }\n@Injectable()\nclass Service extends Base {}") });
    assert.throws(() => inherited.transform("fixture.ts"), /Declare the constructor explicitly/);
});

test("retains AST-only Vite module lowering and rejects unknown decorators in the checked transform", () => {
    const source = 'import { Module, ModuleType } from "@kumi/core";\nclass Service {}\n'
        + '@Module({ id: "fixture", providers: [Service], exports: {} })\nexport class Fixture extends ModuleType {}\n';
    const output = viteModuleDeclarations(ts).transform(source, "/fixture.ts?source");
    assert.match(output, /providers: \[Service\]/);
    assert.match(output, /defineModule as __kumiDefineModule/);
    assert.doesNotMatch(output, /@Module|extends ModuleType/);
    const unknown = fixture({ "fixture.ts": source.replace("class Service", "@Unrelated()\nclass Service") });
    assert.throws(() => unknown.transform("fixture.ts"), /fixture\.ts:2:1: Unsupported WoW decorator/);
});

test("lowers declared lifecycle and aliased events to typed scoped native calls", () => {
    const service = `
import { OnEvent as Listen, type WoWEventMap } from "@kumi/wow";
import { Injectable, type Result } from "@kumi/core";
@Injectable()
export class Active {
    saw = "";
    onModuleInit(): Result<void> { return { ok: true, value: undefined }; }
    onModuleDestroy(): void { this.saw = ""; }
    dispose(): void {}
    @Listen("PLAYER_LOGIN")
    start(): void { this.saw = "ready"; }
    @Listen("UNIT_AURA", { unit: "player" })
    @Listen("UNIT_AURA", { units: ["party1", "party2"] })
    refresh(...[unit, update]: WoWEventMap["UNIT_AURA"]): void { this.saw = update.full ? unit : ""; }
    @Listen("UNIT_AURA")
    observe(this: Active, unit: string): void { this.saw = unit; }
    @Listen("UNIT_AURA")
    ignore(): void { this.saw = ""; }
    @Listen("UNIT_FLAGS")
    flags(unit: string, flags?: string): void { this.saw = flags ?? unit; }
}
`;
    const module = `
import { Module, ModuleType } from "@kumi/core";
import { Active as Service } from "./service";
const __kumiModuleEvents = false;
const metadata = { id: "fixture", providers: [Service], exports: { service: Service } } as const;
@Module(metadata)
export class Fixture extends ModuleType<typeof metadata> {}
`;
    const fixtureFiles = { "fixture.ts": module, "service.ts": service };
    const original = fixture(fixtureFiles);
    const loweredModule = original.transform("fixture.ts");
    const loweredService = original.transform("service.ts");
    assert.equal(loweredService.split("\n").length, service.split("\n").length);
    assert.doesNotMatch(loweredService, /@Listen|@Injectable|\bOnEvent\b/);
    assert.match(loweredModule, /import \{ moduleEvents as __kumiModuleEvents_ \} from "@kumi\/wow"/);
    const callback = (event, method, args, options = "") => "events.value.on(scope, \"" + event
        + "\", (" + args + ") => { if (ready()) instance." + method + "(" + args + "); }" + options + ")";
    const descriptor = [
        "{ provide: Service, inject: [], useClass: Service, lifecycle: {",
        "initialize(this: void, instance: InstanceType<typeof Service>) { return instance.onModuleInit(); },",
        "destroy(this: void, instance: InstanceType<typeof Service>) { instance.onModuleDestroy(); },",
        "subscribe(this: void, instance: InstanceType<typeof Service>, scope: __kumiRuntimeScope, ready: (this: void) => boolean,",
        "input: __kumiResolveProviderInput) { const events = input(__kumiModuleEvents_); if (!events.ok) return events;",
        "const registered0 = " + callback("PLAYER_LOGIN", "start", "") + "; if (!registered0.ok) return registered0;",
        "const registered1 = " + callback("UNIT_AURA", "refresh", "...payload", ', { unit: "player" }') + "; if (!registered1.ok) return registered1;",
        "const registered2 = " + callback("UNIT_AURA", "refresh", "...payload", ', { units: ["party1", "party2"] }') + "; if (!registered2.ok) return registered2;",
        "const registered3 = " + callback("UNIT_AURA", "observe", "__arg0") + "; if (!registered3.ok) return registered3;",
        "const registered4 = " + callback("UNIT_AURA", "ignore", "") + "; if (!registered4.ok) return registered4;",
        "const registered5 = " + callback("UNIT_FLAGS", "flags", "__arg0, __arg1") + "; if (!registered5.ok) return registered5;",
        "} } }",
    ].join(" ");
    assert.ok(loweredModule.includes(descriptor), loweredModule);
    assert.doesNotMatch(loweredModule, /instance\.dispose/);

    const checked = fixture({ "fixture.ts": loweredModule, "service.ts": loweredService }, false);
    checked.emit();
    assert.doesNotMatch(checked.output.get(checked.path("service.js")), /__decorate|OnEvent|Injectable/);
    const wrongPayload = fixture({ "fixture.ts": loweredModule,
        "service.ts": loweredService.replace('WoWEventMap["UNIT_AURA"]', "[unit: number, update: { readonly full: boolean }]") }, false);
    assert.ok(ts.getPreEmitDiagnostics(wrongPayload.program).some(diagnostic =>
        /string.*not assignable.*number/.test(ts.flattenDiagnosticMessageText(diagnostic.messageText, " "))));
});

test("keeps lifecycle-only providers independent of the event host", () => {
    const declarations = controls + "\n"
        + "@Injectable()\nclass Service { onModuleInit(): void {} }\nclass Ordinary { onModuleDestroy(): void {} }\n";
    const original = fixture({ "fixture.ts": declarations + ending.replace("[Service]", "[Service, Ordinary]") });
    const lowered = original.transform("fixture.ts");
    assert.match(lowered, /lifecycle: \{ initialize\(this: void, instance: InstanceType<typeof Service>\) \{ return instance\.onModuleInit\(\); \} \} \}, Ordinary/);
    assert.doesNotMatch(lowered, /@kumi\/wow|subscribe|destroy\(/);
});

test("rejects semantically duplicate and dynamic subscriptions at their declarations", () => {
    const withEvent = (decorators, method = "refresh() {}") => controls + "\n"
        + 'import { OnEvent as Listen } from "@kumi/wow";\n'
        + '@Injectable()\nclass Service {\n' + decorators + "\n" + method + "\n}\n" + ending;
    for (const decorators of [
        '@Listen("UNIT_AURA", { units: ["PARTY2", "party1"] })\n@Listen("UNIT_AURA", { units: ["party1", "party2", "party1"] })',
        '@Listen("UNIT_AURA", { unit: "player" })\n@Listen("UNIT_AURA", { units: ["PLAYER"] })',
        '@Listen("PLAYER_LOGIN")\n@Listen("PLAYER_LOGIN", {})',
    ]) {
        const original = fixture({ "fixture.ts": withEvent(decorators) });
        assert.throws(() => original.transform("fixture.ts"), {
            message: original.path("fixture.ts") + ":6:1: Duplicate @OnEvent subscription on this method",
        });
    }

    for (const [decorator, failure] of [
        ["@Listen(event)", /requires a WoW event name string literal/],
        ['@Listen("UNIT_AURA", options)', /filters must be an object literal/],
        ['@Listen("UNIT_AURA", { units: units })', /units must be an array literal/],
        ['@Listen("UNIT_AURA", { units: ["player", unit] })', /unit filters require nonempty string literals/],
        ['@Listen("UNIT_AURA", { unit: "player", units: ["player"] })', /accepts either a unit or a units filter/],
    ]) {
        const original = fixture({ "fixture.ts": withEvent(decorator) });
        assert.throws(() => original.transform("fixture.ts"), failure);
    }
});

test("rejects unsupported placements and inaccessible lifecycle methods", () => {
    const source = controls + '\nimport { OnEvent } from "@kumi/wow";\n';
    const scenarios = [
        ['class Service { @OnEvent("PLAYER_LOGIN") refresh() {} }\n',
            /@OnEvent belongs on a method of an @Injectable\(\) class/],
        ['@Injectable()\nclass Service { @OnEvent("PLAYER_LOGIN") static refresh() {} }\n',
            /@OnEvent requires a public synchronous instance method/],
        ['@Injectable()\nclass Service { @OnEvent("PLAYER_LOGIN") private refresh() {} }\n',
            /@OnEvent requires a public synchronous instance method/],
        ['@Injectable()\nclass Service { protected onModuleDestroy() {} }\n',
            /onModuleDestroy requires a public synchronous instance method/],
        ['@Injectable()\nclass Service { onModuleInit(name: string) {} }\n',
            /onModuleInit does not take arguments/],
    ];
    for (const [declaration, failure] of scenarios) {
        const original = fixture({ "fixture.ts": source + declaration + ending });
        assert.throws(() => original.transform("fixture.ts"), failure);
    }
});

test("lowers lifecycle in local explicit class descriptors without rewriting their chosen DI", () => {
    const provider = "{ provide: token, inject: [override], useClass: Service }";
    const definitions = controls + `
const token = { name: "service token" };
const override = { name: "override" };
@Injectable()
class Service {
    constructor(@Inject(moduleScope) readonly scope: Lifetime) {}
    onModuleInit(): void {}
}
`;
    const descriptor = ending.replace("[Service]", "[" + provider + "]").replace("service: Service", "service: token");
    const inline = fixture({ "fixture.ts": definitions + descriptor });
    const result = inline.transform("fixture.ts");
    assert.match(result, /provide: token, inject: \[override\], useClass: Service\s*, lifecycle: \{ initialize/);
    assert.doesNotMatch(result, /inject: \[moduleScope\]/);
    const named = fixture({ "fixture.ts": definitions + "const explicit = " + provider + ";\n"
        + descriptor.replace(provider, "explicit") });
    assert.match(named.transform("fixture.ts"), /const explicit = \{ provide: token, inject: \[override\], useClass: Service\s*, lifecycle/);

    const conflict = fixture({ "fixture.ts": definitions + descriptor.replace("useClass: Service", "useClass: Service, lifecycle: {}") });
    assert.throws(() => conflict.transform("fixture.ts"), /cannot combine an explicit lifecycle with @Injectable\(\) lifecycle/);
    const foreign = fixture({
        "fixture.ts": controls + '\nimport { explicit as Service } from "./foreign";\n' + ending,
        "foreign.ts": definitions + "export const explicit = " + provider + ";\n",
    });
    assert.throws(() => foreign.transform("fixture.ts"), /Declare this class provider next to the module/);
});

test("lowers a decorated class to the manual constructor descriptor", () => {
    const body = `
class Store { key = "ready"; }

export class Service {
    constructor(readonly store: Store, readonly scope: Lifetime) {}
    read(this: Service) { return this.store.key; }
}
`;
    const decorated = controls + body
        .replace("export class Service", "@Injectable()\nexport class Service")
        .replace("readonly scope", "@Inject(moduleScope) readonly scope")
        + ending.replace("[Service]", "[Store, Service]");
    const manual = 'import { moduleScope, type Lifetime, defineModule as __kumiDefineModule } from "@kumi/core";\n'
        + body + 'const metadata = { id: "fixture", providers: [Store, { provide: Service, inject: [Store, moduleScope], useClass: Service }], '
        + 'exports: { service: Service } } as const;\nexport const Fixture = __kumiDefineModule(metadata);\n';
    const original = fixture({ "fixture.ts": decorated });
    const lowered = original.transform("fixture.ts");
    // The decorated class lowers to the same provider descriptor a manual module declares.
    const compact = source => source.replace(/\s+/gu, " ");
    const loweredProviders = compact(lowered).match(/providers: \[Store, \{[^\]]*\]/u)?.[0];
    const manualProviders = compact(manual).match(/providers: \[Store, \{[^\]]*\]/u)?.[0];
    assert.ok(loweredProviders, "Expected lowered providers in " + lowered);
    assert.equal(loweredProviders.replace(/\s*,?\s*\}\s*$/u, "}"), manualProviders?.replace(/\s*,?\s*\}\s*$/u, "}"));
    assert.match(compact(lowered), /inject: \[Store, moduleScope\]/);
    assert.match(lowered, /__kumiDefineModule\(metadata\)/);
});

test("lowers feature hooks with the child scope and keeps module hooks separate", () => {
    const source = controls + `
import type { Result } from "@kumi/core";
@Injectable()
class Service {
    onModuleInit(): void {}
    onModuleDestroy(): void {}
    onEnable(this: Service, scope: Lifetime): Result<void> {
        return scope.scope ? { ok: true, value: undefined } : { ok: false, reason: "missing scope" };
    }
    onDisable(): void {}
}
` + ending.replace('id: "fixture",', 'id: "fixture", feature: true,');
    const original = fixture({ "fixture.ts": source });
    const lowered = original.transform("fixture.ts");
    assert.match(lowered, /import type \{ Lifetime as __kumiRuntimeScope \} from "@kumi\/core"/);
    assert.match(lowered, /feature: true, providers: \[/);
    assert.match(lowered, /initialize\(this: void, instance: InstanceType<typeof Service>\) \{ return instance\.onModuleInit\(\); \}/);
    assert.match(lowered, /destroy\(this: void, instance: InstanceType<typeof Service>\) \{ instance\.onModuleDestroy\(\); \}/);
    assert.match(lowered, /enable\(this: void, instance: InstanceType<typeof Service>, scope: __kumiRuntimeScope\) \{ return instance\.onEnable\(scope\); \}/);
    assert.match(lowered, /disable\(this: void, instance: InstanceType<typeof Service>\) \{ instance\.onDisable\(\); \}/);
    assert.doesNotMatch(lowered, /@kumi\/wow|moduleEvents|ResolveProviderInput/);
    fixture({ "fixture.ts": lowered }, false).emit();

    const explicit = fixture({ "fixture.ts": source.replace("[Service]", "[{ provide: Service, inject: [], useClass: Service }]") });
    assert.match(explicit.transform("fixture.ts"), /provide: Service, inject: \[\], useClass: Service\s*, lifecycle: \{/);

    const ordinary = fixture({ "fixture.ts": source.replace("@Injectable()\n", "") });
    assert.doesNotMatch(ordinary.transform("fixture.ts"), /lifecycle|__kumiRuntimeScope/);
});

test("diagnoses feature hooks in provable non-feature modules including reused provider lists", () => {
    const service = controls + "\n@Injectable()\nclass Service { onEnable(scope: Lifetime): void {} }\n";
    const nonFeature = /Class onEnable\/onDisable hooks require feature: true in this @Module/;
    for (const source of [
        service + ending,
        service + ending.replace('id: "fixture",', 'id: "fixture", feature: false,'),
        service + "const feature = false as const;\n" + ending.replace('id: "fixture",', 'id: "fixture", feature,'),
        service + ending.replace("[Service]", "[{ provide: Service, inject: [], useClass: Service }]"),
        service + 'const providers = [Service] as const;\n'
            + ending.replace('id: "fixture", providers: [Service]', 'id: "first", feature: true, providers')
            + ending.replaceAll("metadata", "other").replace("class Fixture", "class Other")
                .replace('id: "fixture", providers: [Service]', 'id: "second", providers'),
    ]) {
        const original = fixture({ "fixture.ts": source });
        assert.throws(() => original.transform("fixture.ts"), nonFeature);
    }
});

test("checks arity and accessibility of explicit feature hooks", () => {
    const source = controls + "\n@Injectable()\nclass Service { HOOK }\n"
        + ending.replace('id: "fixture",', 'id: "fixture", feature: true,');
    for (const [hook, failure] of [
        ["onEnable() {}", /onEnable requires one feature scope parameter/],
        ["onEnable(...scopes: Lifetime[]) {}", /onEnable requires one feature scope parameter/],
        ["private onEnable(scope: Lifetime) {}", /onEnable requires a public synchronous instance method/],
        ["onDisable(scope: Lifetime) {}", /onDisable does not take arguments/],
        ["static onDisable() {}", /onDisable requires a public synchronous instance method/],
    ]) {
        const original = fixture({ "fixture.ts": source.replace("HOOK", hook) });
        assert.throws(() => original.transform("fixture.ts"), failure);
    }
});

test("renamed module markers preserve diagnostics on subsequent source lines", () => {
    const source = [
        'import { Module as Define, ModuleType as Base } from "@kumi/core";',
        '@Define({',
        '    id: "party", providers: [], exports: {}',
        '})',
        'class Party extends Base {}',
        'const wrong: string = 42;',
    ].join("\r\n");
    const result = transformModuleDeclarations(ts, "party.ts", source);
    assert.equal(result.split(/\r?\n/)[5], 'const wrong: string = 42;');
    assert.throws(() => transformModuleDeclarations(ts, "party.ts", source.replace('"party"', 'getId()')),
        /party\.ts:3:9:/);
});

test("plain feature classes accept omitted providers and exports", () => {
    const source = 'import { Module } from "@kumi/core";\n@Module({ id: "plain" })\nexport class Plain {}';
    for (const result of [fixture({ "plain.ts": source }).transform("plain.ts"),
        viteModuleDeclarations(ts).transform(source, "/plain.ts")]) {
        assert.match(result, /export const Plain = __kumiDefineModule\(/);
        assert.doesNotMatch(result, /@Module|class Plain/);
    }
    const invalid = source.replace("class Plain {}", "class Plain extends Other {}");
    assert.throws(() => fixture({ "plain.ts": invalid }).transform("plain.ts"), /ModuleType/);
});
