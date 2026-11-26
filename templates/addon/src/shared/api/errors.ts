import { api } from "@kumi/wow";

export function reportNativeError(reason: string) {
    api.geterrorhandler()(reason);
}
