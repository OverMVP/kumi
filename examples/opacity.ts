import { useT } from "@kumi/translate";
import { v } from "@kumi/validate";

const percent = v.number().min(0).max(100);
const t = useT();

/** Format a numeric setting from a saved profile, including a missing or outdated value. */
export function opacityLabel(input: unknown): string {
    const result = percent.safeParse(input);
    if (!result.success) return t("Invalid opacity");
    return t("Opacity") + " " + result.data + "%";
}
