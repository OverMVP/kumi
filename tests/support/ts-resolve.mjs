// Let Node's test runner import SDK TypeScript sources that use extensionless relative imports.
import { registerHooks } from "node:module";

registerHooks({
    resolve(specifier, context, nextResolve) {
        try {
            return nextResolve(specifier, context);
        } catch (error) {
            if (error?.code !== "ERR_MODULE_NOT_FOUND" || !/^\.{1,2}\//u.test(specifier) || /\.[cm]?[jt]s$/u.test(specifier)) throw error;
            return nextResolve(specifier + ".ts", context);
        }
    },
});
