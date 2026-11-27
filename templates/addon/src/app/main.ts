import { startAddon } from "@kumi/wow";
import { AppModule } from "./app.module";
import { theme } from "./theme";

export const addon = startAddon(AppModule, { theme });
