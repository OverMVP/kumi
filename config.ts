export interface BundleImport<Bundle extends string = string> {
    bundle: Bundle;
    mode: "embedded" | "plugin";
    /** Generate the Lua build entry from the feature module's activate export. */
    entry?: "module";
}

export interface KumiConfig<Bundle extends string = string> {
    build?: {
        /** AddOns directory. Relative paths start at the project workspace. */
        addonsDir?: string;
        imports?: readonly BundleImport<Bundle>[];
    };
    dev?: {
        port?: number;
    };
}
