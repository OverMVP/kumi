import { cvar, defineCVars, type RuntimeScope } from "../src";
import { api, asTexture, cvars, createFrame, createWoWCVars, reveal, setRawField, type EventApi, type SecretValue, type Texture } from "../wow";

export function checkWoWTypes(events: EventApi, scope: RuntimeScope, opaqueColor: SecretValue<number>) {
    const [name] = api.UnitName("player");
    const readable: string | undefined = reveal(name);
    const [icon] = api.C_Spell.GetSpellTexture(123);
    const texture: number | undefined = icon;

    const panel = createFrame("Frame");
    const button = createFrame("Button", undefined, panel);
    button.SetSize(120, 24);
    button.SetPoint("CENTER", panel);
    button.SetScript("OnClick", (self, mouseButton) => {
        if (mouseButton === "LeftButton") self.Disable();
    });
    const text = panel.CreateFontString(undefined, "OVERLAY");
    text.SetText(readable ?? "");
    const normal: Texture | undefined = button.GetNormalTexture();
    const barFill: Texture | undefined = createFrame("StatusBar", undefined, panel).GetStatusBarTexture();
    const [region] = panel.GetRegions();
    asTexture(region)?.SetTexture(texture);
    normal?.SetTexture(texture);
    text.SetTextColor(opaqueColor, 0, 1, opaqueColor);
    normal?.SetVertexColor(0, opaqueColor, 1, opaqueColor);
    // @ts-expect-error Native color channels are numeric.
    text.SetTextColor("1", 0, 1);
    // @ts-expect-error Native opacity is numeric.
    normal?.SetVertexColor(1, 0, 1, "0");
    barFill?.SetTexture(texture);

    const cancel = events.on(scope, "UNIT_SPELLCAST_SUCCEEDED", (unit, _cast, spell, bar) => {
        const unitToken: string | undefined = reveal(unit);
        const spellID: number | undefined = reveal(spell);
        if (unitToken === "player" && spellID === bar) button.Enable();
    }, { unit: "player" });
    if (cancel.ok) cancel.value();
    // @ts-expect-error The event name must appear in the client documentation.
    events.on(scope, "UNIT_UNKNOWN_KUMI_EVENT", () => {});
    // @ts-expect-error OnClick belongs to buttons.
    panel.SetScript("OnClick", () => {});
    // @ts-expect-error A potentially secret Lua value needs a guard before arithmetic.
    events.on(scope, "UNIT_SPELLCAST_SUCCEEDED", (_unit, _cast, spell) => spell + 1);

    return texture;
}

export function checkCVarTypes() {
    const density: 0 | 1 | 2 | undefined = cvars.read("graphicsSpellDensity");
    const queue: number | undefined = cvars.readDefault("SpellQueueWindow");
    const local = createWoWCVars(defineCVars({ addonCompactMode: cvar.boolean }));
    local.register("addonCompactMode", true);
    cvars.write("graphicsProjectedTextures", false);
    // @ts-expect-error Misspelled client CVar names are rejected.
    cvars.read("SpellQueueWindo");
    // @ts-expect-error Setters accept the selected CVar's value type.
    cvars.write("SpellQueueWindow", "100");
    // @ts-expect-error Spell density has exactly three supported values.
    cvars.write("graphicsSpellDensity", 3);
    // @ts-expect-error The addon setting is a boolean.
    local.write("addonCompactMode", 1);
    return { density, queue };
}

export function checkRawFieldTypes(table: object) {
    setRawField(table, "enabled", false);
    setRawField(table, 71, undefined);
    // @ts-expect-error Only Lua tables can hold raw fields.
    setRawField(3, "enabled", true);
}
