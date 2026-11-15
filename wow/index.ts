import { createFrameDriver, type Clock } from "../src";
import type { WoWApi } from "./contract";
import { api, isSecret, reveal } from "./native";
import { cvars } from "./cvars";
import { rawField } from "./lua-table";
export { api, isSecret, reveal } from "./native";
export type { LuaMultiReturn, SecretValue, WoWGlobals } from "./native";
export { createFrame } from "./frames";
export { bindAuraDispelTexture, configureAuraMouse } from "./aura-button";
export type { AuraDispelColorMap, AuraDispelTextureOptions, AuraTooltipMode } from "./aura-button";
export { createAuraContainer } from "./aura-container";
export type { AuraButton, AuraCandidateFilters, AuraContainer, AuraContainerGroup, AuraContainerOptions, AuraContainerSlot,
    AuraGroupFilter } from "./aura-container";
export type { AnimationGroup, BackdropFrame, BackdropInfo, Button, FontString, Frame, FrameEventRegistration, FrameMap,
    FrameType, FrameParent, Region, StatusBar, Texture } from "./frames";
export { asTexture, canAccessRegion, setFrameEventListening } from "./frame-access";
export { createEvents } from "./events";
export { findSlashCommand } from "./commands";
export { macroBook } from "./macro-book";
export { createWoWCVars, cvars, rawCVars } from "./cvars";
export type { WoWCVarEntry, WoWCVarInfo, WoWRawCVars } from "./cvars";
export { wowCVarSchema } from "./cvar-schema";
export type { WoWCVarName, WoWCVarSchema, WoWCVarValue } from "./cvar-schema";
export { mountNative } from "./view";
export type { NativeViewOptions } from "./view";
export { protect } from "./protect";
export { luaString } from "./lua-string";
export { rawField, setRawField, weakKeys } from "./lua-table";
export type { EventApi, EventOptions, EventScope, WoWEvent, WoWEventMap } from "./contract";

declare const DoReadyCheck: ((this: void) => void) | undefined;

export const clock: Clock = (seconds, callback) => {
    const timer = api.C_Timer.NewTimer(seconds, callback);
    return () => timer.Cancel();
};

const profileClock = rawField<(this: void) => number>(api, "debugprofilestop");
export const frameTiming = {
    nowMs: () => profileClock?.() ?? api.GetTime() * 1000,
    inCombat: () => api.InCombatLockdown() === true,
};
export const frameDriver = createFrameDriver(clock, frameTiming);

export const wow: WoWApi = {
    cvars,
    now: () => api.GetTime(),
    inCombat: frameTiming.inCombat,
    spellIcon: spellId => {
        if (isSecret(spellId) || !api.C_Spell) return undefined;
        const [icon] = api.C_Spell.GetSpellTexture(spellId);
        return reveal(icon);
    },
    party: {
        inGroup: category => api.IsInGroup(category) === true,
        isLeader: () => api.UnitIsGroupLeader("player") === true,
        isAssistant: () => api.UnitIsGroupAssistant?.("player") === true,
        readyCheck: () => { (api.C_PartyInfo?.DoReadyCheck ?? DoReadyCheck)?.(); },
        countdown: seconds => api.C_PartyInfo?.DoCountdown?.(seconds) === true,
    },
};
