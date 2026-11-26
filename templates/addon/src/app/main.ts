import { api, startAddon } from "@kumi/wow";
import { AppModule } from "./app.module";

export const addon = startAddon(AppModule);
if (!addon.ok) api.geterrorhandler()(addon.reason);
