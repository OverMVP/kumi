import { startAddon } from "@kumi/wow";
import { reportNativeError } from "../shared/api/errors";
import { AppModule } from "./app.module";

export const addon = startAddon(AppModule);
if (!addon.ok) reportNativeError(addon.reason);
