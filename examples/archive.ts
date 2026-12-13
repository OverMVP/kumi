import { savedVariablesStorage } from "@kumi/wow";

type Archive = { slots: Record<number, boolean> };
const bags = savedVariablesStorage({
    global: "MyAddonDB",
    key: "bags",
    defaults: { selected: "", records: {} as Record<string, Archive> },
});

export function saveCharacter(guid: string, archive: Archive) {
    return bags.writeEntry("records", guid, archive);
}
