export interface BundleImport<Bundle extends string = string> {
    bundle: Bundle;
    mode: "embedded" | "plugin";
    /** Generate the Lua build entry from the feature module's activate export. */
    entry?: "module";
}

export interface LazyModuleEntry {
    /** Decorated module's TypeScript file, relative to the project. */
    readonly module: string;
    readonly export: string;
}

export interface KumiConfig<Bundle extends string = string> {
    build?: {
        /** AddOns directory. Relative paths start at the project workspace. */
        addonsDir?: string;
        imports?: readonly BundleImport<Bundle>[];
        lazyModules?: Readonly<Record<string, LazyModuleEntry>>;
    };
    dev?: {
        port?: number;
    };
}
