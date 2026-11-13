export interface BundleImport<Bundle extends string = string> {
    bundle: Bundle;
    mode: "embedded" | "plugin";
}

export interface KumiConfig<Bundle extends string = string> {
    build?: {
        /** AddOns directory. Relative paths start at the project workspace. */
        addonsDir?: string;
        /** Placement of modules supported by the host's packager. */
        imports?: readonly BundleImport<Bundle>[];
    };
    dev?: {
        port?: number;
    };
}
