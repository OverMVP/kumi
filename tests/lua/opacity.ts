import { configureTranslation } from "@kumi/translate";
import { opacityLabel } from "../../examples/opacity";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

if (opacityLabel(0) !== "Opacity 0%") error("The initial resolver must keep zero visible");
configureTranslation(key => key === "Opacity" ? "Непрозрачность" : key);
if (opacityLabel(100) !== "Непрозрачность 100%") error("An existing translator must use the installed locale");
if (opacityLabel(undefined) !== "Invalid opacity") error("Missing profile field");
for (const input of ["75", -1, 101]) {
    if (opacityLabel(input) !== "Invalid opacity") error("A missing or invalid saved value must use the fallback label");
}
configureTranslation();
if (opacityLabel(75) !== "Opacity 75%") error("Reset must restore the default resolver for existing translators");
print("opacity: saved settings and locale changes passed");
