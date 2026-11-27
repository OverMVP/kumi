import type { AppTheme } from "@kumi/wow";
import { rounded, uiFont } from "../shared/api/native-art";
import { rangeSkin } from "../shared/ui/range-skin";

/** Textures, fonts and control skins for every view and window of the addon. */
export const theme: AppTheme = { rounded, fontSize: uiFont, rangeSkin };
