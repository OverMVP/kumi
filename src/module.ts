export interface ModuleContext<Services extends object> {
    readonly services: Readonly<Services>;
}

export interface ModuleDefinition<Imports extends object, Exports extends object> {
    readonly imports: Imports;
    readonly exports: (this: void, context: ModuleContext<Imports>) => Exports;
}

export interface Module<Exports extends object> {
    readonly exports: Readonly<Exports>;
}

export function defineModule<Imports extends object, Exports extends object>(
    definition: ModuleDefinition<Imports, Exports>,
): Module<Exports> {
    return { exports: definition.exports({ services: definition.imports }) };
}
