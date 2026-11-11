import type { RuntimeScope } from "../src";
import { api, createFrame, reveal, type EventApi } from "../wow";

export function checkWoWTypes(events: EventApi, scope: RuntimeScope) {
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

    const subscription = events.on(scope, "UNIT_SPELLCAST_SUCCEEDED", (unit, _cast, spell, bar) => {
        const unitToken: string | undefined = reveal(unit);
        const spellID: number | undefined = reveal(spell);
        if (unitToken === "player" && spellID === bar) button.Enable();
    }, { unit: "player" });
    if (subscription.ok) subscription.value();
    // @ts-expect-error The event name must appear in the client documentation.
    events.on(scope, "UNIT_UNKNOWN_KUMI_EVENT", () => {});
    // @ts-expect-error OnClick belongs to buttons.
    panel.SetScript("OnClick", () => {});
    // @ts-expect-error A potentially secret Lua value needs a guard before arithmetic.
    events.on(scope, "UNIT_SPELLCAST_SUCCEEDED", (_unit, _cast, spell) => spell + 1);

    return texture;
}
