import { createElement, type Element, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { ok } from "../src/result";
import type { Button, Frame } from "./frames";
import { observeGameMenuLayout, visitGameMenuButtons } from "./game-menu";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { NativeButton, type NativeButtonProps, type NativeButtonSource } from "./native-button";
import { observedNativeButtonSource } from "./native-button-source";
import { observeStockButtonRail, readStockRailButton, readStockRailHost, type StockButtonRailKind } from "./native-button-rail";
import { createNativeRailPlacement } from "./native-rail-placement";
import { readNativeSkinRegion } from "./native-window-skin";

function Root(this: void, props: NativeIntrinsicElements["div"]) {
    return createElement("div", props);
}

function readGameMenu() {
    return readNativeSkinRegion("Frame", "GameMenuFrame");
}

interface LogoutMenu extends Frame {
    GetLogoutText?(this: LogoutMenu): string;
}

function readGameMenuButton(frame: Frame, key: string, legacyName?: string): Button | undefined {
    // Modern clients reuse the same button pool for different actions each time the menu opens.
    if (key === "RETURN_TO_GAME") {
        const close = readNativeSkinRegion("Button", "closeButton", frame);
        if (close !== undefined) return close;
    }
    const caption = key === "LOG_OUT" && typeof reveal((frame as LogoutMenu).GetLogoutText) === "function"
        ? reveal((frame as LogoutMenu).GetLogoutText?.()) : reveal(rawField<string>(api, key));
    if (typeof caption === "string" && caption !== "") {
        let found: Button | undefined;
        const visited = visitGameMenuButtons(frame, button => {
            if (found === undefined && reveal(button.GetText()) === caption) found = button;
        });
        if (visited.ok && found !== undefined) return found;
    }
    if (legacyName !== undefined) return readNativeSkinRegion("Button", legacyName);
}

function gameButton(key: string, legacyName?: string) {
    const observed = observedNativeButtonSource(() => {
        const frame = readGameMenu();
        return frame === undefined ? undefined : readGameMenuButton(frame, key, legacyName);
    }, readGameMenu, observeGameMenuLayout);
    const source: NativeButtonSource = { read: observed.read, observe: observed.observe, stageInitialPlacement: true };
    return (props: NativeButtonProps): Element<"button"> => NativeButton({ ...props as OwnedRecord<NativeButtonProps>, source });
}

export const GameMenuParameters = gameButton("GAMEMENU_OPTIONS", "GameMenuButtonOptions");
export const GameMenuShop = gameButton("BLIZZARD_STORE", "GameMenuButtonStore");
export const GameMenuAddOns = gameButton("ADDONS", "GameMenuButtonAddons");
export const GameMenuEditMode = gameButton("HUD_EDIT_MODE_MENU");
export const GameMenuWhatsNew = gameButton("GAMEMENU_NEW_BUTTON");
export const GameMenuRatings = gameButton("RATINGS_MENU");
export const GameMenuSupport = gameButton("GAMEMENU_SUPPORT", "GameMenuButtonHelp");
export const GameMenuMacros = gameButton("MACROS", "GameMenuButtonMacros");
export const GameMenuRewards = gameButton("GAME_MENU_SHOW_REWARDS");
export const GameMenuExternalEvent = gameButton("GAMEMENU_EXTERNALEVENT");
export const GameMenuLogout = gameButton("LOG_OUT", "GameMenuButtonLogout");
export const GameMenuExit = gameButton("EXIT_GAME", "GameMenuButtonQuit");
export const GameMenuReturn = gameButton("RETURN_TO_GAME", "GameMenuButtonContinue");

export const GameMenuFrame = {
    Root, Parameters: GameMenuParameters, Shop: GameMenuShop, AddOns: GameMenuAddOns, EditMode: GameMenuEditMode,
    WhatsNew: GameMenuWhatsNew, Ratings: GameMenuRatings, Support: GameMenuSupport, Macros: GameMenuMacros,
    Rewards: GameMenuRewards, ExternalEvent: GameMenuExternalEvent, Logout: GameMenuLogout, Exit: GameMenuExit, Return: GameMenuReturn,
};

const railLayouts = { bags: createNativeRailPlacement("bags"), micro: createNativeRailPlacement("micro") };

function railButton(kind: StockButtonRailKind, name: string) {
    const layout = railLayouts[kind];
    const observed = observedNativeButtonSource(
        () => readStockRailButton(kind, name),
        () => readStockRailHost(kind),
        (_, scope, refresh) => {
            const watched = observeStockButtonRail(kind, scope, () => {
                layout.invalidate();
                refresh();
            });
            return watched.ok ? ok(undefined) : watched;
        },
    );
    const source: NativeButtonSource = { read: observed.read, observe: observed.observe, layout };
    return (props: NativeButtonProps): Element<"button"> => NativeButton({ ...props as OwnedRecord<NativeButtonProps>, source });
}

export const MicroMenuCharacter = railButton("micro", "CharacterMicroButton");
export const MicroMenuProfessions = railButton("micro", "ProfessionMicroButton");
export const MicroMenuSpellbook = railButton("micro", "SpellbookMicroButton");
export const MicroMenuTalents = railButton("micro", "TalentMicroButton");
export const MicroMenuLegacy = railButton("micro", "LegacyMicroButton");
export const MicroMenuAchievements = railButton("micro", "AchievementMicroButton");
export const MicroMenuQuestLog = railButton("micro", "QuestLogMicroButton");
export const MicroMenuHousing = railButton("micro", "HousingMicroButton");
export const MicroMenuGuild = railButton("micro", "GuildMicroButton");
export const MicroMenuSocial = railButton("micro", "SocialsMicroButton");
export const MicroMenuDungeonFinder = railButton("micro", "LFDMicroButton");
export const MicroMenuPvP = railButton("micro", "PVPMicroButton");
export const MicroMenuCollections = railButton("micro", "CollectionsMicroButton");
export const MicroMenuAdventureGuide = railButton("micro", "EJMicroButton");
export const MicroMenuHelp = railButton("micro", "HelpMicroButton");
export const MicroMenuShop = railButton("micro", "StoreMicroButton");
export const MicroMenuGameMenu = railButton("micro", "MainMenuMicroButton");

export const MicroMenu = {
    Root, Character: MicroMenuCharacter, Professions: MicroMenuProfessions, Spellbook: MicroMenuSpellbook,
    Talents: MicroMenuTalents, Legacy: MicroMenuLegacy, Achievements: MicroMenuAchievements, QuestLog: MicroMenuQuestLog,
    Housing: MicroMenuHousing, Guild: MicroMenuGuild, Social: MicroMenuSocial, DungeonFinder: MicroMenuDungeonFinder,
    PvP: MicroMenuPvP, Collections: MicroMenuCollections, AdventureGuide: MicroMenuAdventureGuide, Help: MicroMenuHelp,
    Shop: MicroMenuShop, GameMenu: MicroMenuGameMenu,
};

export const BagsBackpack = railButton("bags", "MainMenuBarBackpackButton");
export const BagsExpand = railButton("bags", "BagBarExpandToggle");
export const BagsFirst = railButton("bags", "CharacterBag0Slot");
export const BagsSecond = railButton("bags", "CharacterBag1Slot");
export const BagsThird = railButton("bags", "CharacterBag2Slot");
export const BagsFourth = railButton("bags", "CharacterBag3Slot");
export const BagsReagent = railButton("bags", "CharacterReagentBag0Slot");
export const BagsKeyring = railButton("bags", "KeyRingButton");

export const BagsBar = {
    Root, Backpack: BagsBackpack, Expand: BagsExpand, First: BagsFirst, Second: BagsSecond, Third: BagsThird,
    Fourth: BagsFourth, Reagent: BagsReagent, Keyring: BagsKeyring,
};
