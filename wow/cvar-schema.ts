import { cvar, defineCVars, type CVarName, type CVarValueFor } from "../src";

// ConsoleGetAllCommands lists names and help. The client transports every CVar value as text.
export const wowCVarSchema = defineCVars({
    SpellQueueWindow: cvar.integer(0, 400),
    graphicsTextureResolution: cvar.oneOf(0, 1, 2),
    graphicsSpellDensity: cvar.oneOf(0, 1, 2),
    graphicsProjectedTextures: cvar.boolean,
    graphicsViewDistance: cvar.integer(0, 9),
    graphicsEnvironmentDetail: cvar.integer(0, 9),
    graphicsGroundClutter: cvar.integer(0, 9),
    graphicsShadowQuality: cvar.integer(0, 5),
    graphicsLiquidDetail: cvar.oneOf(0, 1, 2, 3),
    sunShafts: cvar.oneOf(0, 1, 2),
    graphicsParticleDensity: cvar.integer(0, 5),
    graphicsSSAO: cvar.integer(0, 4),
    graphicsDepthEffects: cvar.oneOf(0, 1, 2, 3),
    graphicsComputeEffects: cvar.integer(0, 4),
    graphicsOutlineMode: cvar.oneOf(0, 1, 2),
    weatherDensity: cvar.oneOf(0, 1, 2, 3),
    ffxGlow: cvar.boolean,
    ffxDeath: cvar.boolean,
    colorblindMode: cvar.boolean,
    colorblindSimulator: cvar.oneOf(0, 1, 2, 3),
    colorblindWeaknessFactor: cvar.number,
    showToastWindow: cvar.boolean,
    toastDuration: cvar.number,
});

export type WoWCVarSchema = typeof wowCVarSchema;
export type WoWCVarName = CVarName<WoWCVarSchema>;
export type WoWCVarValue<Name extends WoWCVarName> = CVarValueFor<WoWCVarSchema, Name>;
