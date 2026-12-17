import { savedVariablesStorage } from "@kumi/wow";

type Archive = { slots: Record<number, boolean> };
// Use the account-wide name from addon.savedVariables. Reserve this key for the archive.
const bags = savedVariablesStorage({
    global: "MyAddonDB",
    key: "bags",
    defaults: { selected: "", records: {} as Record<string, Archive> },
});

export function saveCharacter(guid: string, archive: Archive | undefined) {
    return bags.writeEntry("records", guid, archive);
}
