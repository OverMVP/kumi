import type { LuaMultiReturn, SecretValue, SimpleFont, WoWGlobals } from "@kumi/wow-generated";
import type { FrameParent, Texture } from "./frames";
import type { SecureFrame, SecureScript } from "./secure-transaction";

export type { LuaMultiReturn, SecretValue, WoWGlobals } from "@kumi/wow-generated";

type BaseUnitToken = Lowercase<Exclude<keyof WoWGlobals["Enum"]["UnitTokenType"], "None">>;
export type UnitToken = BaseUnitToken | `${BaseUnitToken}target` | `${BaseUnitToken}targettarget`;

type UnitClassResult = ReturnType<WoWGlobals["UnitClass"]>;

interface TimerHandle {
    Cancel(this: TimerHandle): void;
    IsCancelled(this: TimerHandle): boolean;
}

// Blizzard describes the callback for these functions. The value they return is the timer handle.
type TimerApi = Omit<WoWGlobals["C_Timer"], "NewTimer" | "NewTicker"> & {
    NewTimer(this: void, seconds: number, callback: (this: void, timer: TimerHandle) => void): TimerHandle;
    NewTicker(this: void, seconds: number, callback: (this: void, timer: TimerHandle) => void, iterations?: number): TimerHandle;
};

// The Vanilla group finder exposes these methods on Forever (Interface 16001).
// They are absent from LFGListInfoDocumentation. Keep the generated calls and
// their multiple returns intact. None of the additions is required on Retail.
type FinderCounts = Partial<Record<"TANK" | "HEALER" | "DAMAGER", number | SecretValue<number>>>;
type FinderLanguageFilter = NonNullable<Parameters<WoWGlobals["C_LFGList"]["Search"]>[3]>;
interface GroupFinderCatalog {
    GetAvailableCategories?(this: void): number[] | undefined;
    GetAvailableActivities?(this: void, categoryID: number, activityGroupID?: number): number[] | undefined;
    GetAvailableLanguageSearchFilter?(this: void): (keyof FinderLanguageFilter)[] | undefined;
    GetDefaultLanguageSearchFilter?(this: void): Partial<FinderLanguageFilter> | undefined;
    GetSearchResultMemberCounts?(this: void, searchResultID: number): FinderCounts | SecretValue<FinderCounts> | undefined;
    GetSearchResultEncounterInfo?(this: void, searchResultID: number):
        (string | SecretValue<string>)[] | SecretValue<string[]> | undefined;
}

interface MerchantApi {
    GetNumJunkItems?(this: void): number;
    IsSellAllJunkEnabled?(this: void): boolean;
    SellAllJunkItems?(this: void): void;
}

// Native globals omitted by Blizzard's generated API documentation.
interface LegacyGlobals {
    /** Forever regional names and realm rules are absent from the retail declarations. */
    RegionalUniqueNamesEnabled?(this: void): boolean;
    readonly Enum: WoWGlobals["Enum"] & {
        readonly GameRule?: {
            readonly PvPRuleset?: number;
            readonly RPRuleset?: number;
            readonly HardcoreRuleset?: number;
        };
    };
    GetCursorInfo(this: void): LuaMultiReturn<[kind?: string, first?: number, detail?: unknown, spellId?: number]>;
    PlayerHasToy(this: void, itemID: number): boolean;
    readonly C_ToyBox?: {
        GetNumFilteredToys(this: void): number;
        GetToyFromIndex(this: void, index: number): number;
        GetToyInfo(this: void, itemID: number): LuaMultiReturn<[id?: number, name?: string, icon?: number]>;
    };
    GetFlyoutInfo?(this: void, flyoutID: number): LuaMultiReturn<[name?: string, description?: string, slots?: number, known?: boolean]>;
    GetFlyoutSlotInfo?(this: void, flyoutID: number, index: number): LuaMultiReturn<[id?: number, override?: number, known?: boolean, name?: string]>;
    GameTooltip_SuppressAutomaticCompareItem?(this: void, tooltip: object): void;
    GameTooltip_ShowCompareItem?(this: void, tooltip: object): void;
    DressUpLink?(this: void, link: string): boolean | void;
    DressUpItemLink?(this: void, link: string): boolean | void;
    DressUpTransmogLink?(this: void, link: string): boolean | void;
    ExtractHyperlinkString?(this: void, link: string): LuaMultiReturn<[type?: string, value?: string, hyperlink?: string]>;
    readonly GameTooltip?: {
        SetOwner(this: object, owner: FrameParent, anchor: string): void;
        GetOwner?(this: object): FrameParent | undefined;
        SetHyperlink?(this: object, link: string): boolean | void;
        SetUnit?(this: object, unit: string): void;
        SetItemByID(this: object, itemId: number): void;
        SetItemKey?(this: object, itemId: number, itemLevel: number, itemSuffix: number, requiredLevel?: number): boolean | void;
        SetSpellByID(this: object, spellId: number): void;
        SetToyByItemID?(this: object, itemId: number): boolean;
        SetAction?(this: object, slot: number): boolean;
        SetText(this: object, text: string): void;
        Show(this: object): void;
        Hide(this: object): void;
    };
    CreateFont(this: void, name: string): SimpleFont;
    CreateColor?(this: void, red: number, green: number, blue: number, alpha: number): unknown;
    readonly CurveConstants?: { readonly ScaleTo100?: Parameters<WoWGlobals["UnitHealthPercent"]>[2] };
    /** Forever skill lines. The retail definitions do not include this namespace. */
    readonly C_SkillInfo?: {
        GetSkillLineInfoByID(this: void, id: number): {
            readonly rank: number | SecretValue<number>;
            readonly modifier: number | SecretValue<number>;
            readonly tempPoints: number | SecretValue<number>;
        } | undefined;
    };
    readonly C_MerchantFrame?: MerchantApi;
    readonly C_PetBattles?: WoWGlobals["C_PetBattles"] & { CancelPVPDuel?(this: void): void };
    readonly NUM_BAG_SLOTS?: number;
    readonly NUM_TOTAL_EQUIPPED_BAG_SLOTS?: number;
    readonly GetItemInfo?: WoWGlobals["C_Item"]["GetItemInfo"];
    readonly LE_PARTY_CATEGORY_HOME?: number;
    readonly LE_PARTY_CATEGORY_INSTANCE?: number;
    GetTaxiMapID?(this: void): number | undefined;
    GetNumRoutes?(this: void, slot: number): number;
    TaxiGetNodeSlot?(this: void, slot: number, hop: number, source: boolean): number;
    TaxiNodeName?(this: void, slot: number): string | undefined;
    GetNumGroupMembers(this: void, category?: number): number;
    GetNumSubgroupMembers?(this: void, category?: number): number;
    GetInventoryItemDurability?(this: void, slot: number): LuaMultiReturn<[
        current?: number | SecretValue<number>, maximum?: number | SecretValue<number>,
    ]>;
    GetInventoryItemTexture?(this: void, unit: string, slot: number): number | string | SecretValue<number | string> | undefined;
    GetInventoryItemLink?(this: void, unit: string, slot: number): string | SecretValue<string> | undefined;
    GetAverageItemLevel?(this: void): LuaMultiReturn<[overall?: number | SecretValue<number>, equipped?: number | SecretValue<number>]>;
    IsInRaid(this: void, category?: number): boolean;
    UnitHasIncomingResurrection?(this: void, unit: string): boolean | SecretValue<boolean>;
    readonly RAID_CLASS_COLORS?: Readonly<Partial<Record<string, { readonly r: number; readonly g: number; readonly b: number }>>>;
    readonly SlashCmdList?: Record<string, (this: void, input: string) => void>;
    readonly TooltipDataProcessor?: {
        readonly AllTypes?: unknown;
        AddTooltipPreCall?(this: void, type: unknown, callback: (this: void, tooltip: unknown, data: unknown) => void): void;
        AddTooltipPostCall?(this: void, type: unknown, callback: (this: void, tooltip: unknown, data: unknown) => void): void;
    };
    AcceptQuest?(this: void): void;
    CompleteQuest?(this: void): void;
    IsQuestCompletable?(this: void): boolean;
    GetNumQuestChoices?(this: void): number;
    GetQuestReward?(this: void, choice: number): void;
    GetQuestLogSpecialItemInfo?(this: void, questLogIndex: number): LuaMultiReturn<[
        link?: string, texture?: number | string, count?: number, showWhenComplete?: boolean,
    ]>;
    GetAchievementInfo?(this: void, achievementID: number): LuaMultiReturn<[
        id?: number, name?: string, points?: number, completed?: boolean, month?: number, day?: number,
        year?: number, description?: string, flags?: number, icon?: number, rewardText?: string,
        isGuild?: boolean, earnedByMe?: boolean, earnedBy?: string,
    ]>;
    GetAchievementNumCriteria?(this: void, achievementID: number): number;
    GetAchievementCriteriaInfo?(this: void, achievementID: number, criteriaIndex: number): LuaMultiReturn<[
        text?: string, criteriaType?: number, completed?: boolean, quantity?: number, required?: number,
        character?: string, flags?: number, assetID?: number, quantityString?: string, criteriaID?: number,
        eligible?: boolean, duration?: number, elapsed?: number,
    ]>;
    date?(this: void, format: string, timestamp?: number): string;
    UnitIsInInteractRange?(this: void, unit: string): boolean | SecretValue<boolean>;
    // Forever exposes a fifth parameter for choosing the gamepad version of a cursor.
    SetUnitCursorTexture(this: void, texture: Texture | Parameters<WoWGlobals["SetUnitCursorTexture"]>[0],
        unit: string, style?: Parameters<WoWGlobals["SetUnitCursorTexture"]>[2], includeLowPriority?: boolean,
        preferGamepadIcon?: boolean): boolean;
    GetInboxNumItems?(this: void): LuaMultiReturn<[visible: number, total?: number]>;
    GetInboxHeaderInfo?(this: void, index: number): LuaMultiReturn<[
        icon: unknown, stationery: unknown, sender: unknown, subject: unknown, money: number | undefined,
        cod: number | undefined, daysLeft: number | undefined, attachments?: number, read?: boolean, returned?: boolean,
    ]>;
    GetInboxInvoiceInfo?(this: void, index: number): LuaMultiReturn<[
        kind: string | undefined, item: string | undefined, player: unknown, bid: number | undefined,
        buyout: number | undefined, deposit: number | undefined, fee: number | undefined,
        delay: unknown, hour: unknown, minute: unknown, quantity?: number, commerce?: boolean,
    ]>;
    GetNumLootItems?(this: void): number;
    GetLootSlotLink?(this: void, slot: number): string | SecretValue<string> | undefined;
    GetLootSlotInfo?(this: void, slot: number): LuaMultiReturn<[
        icon?: number, name?: string | SecretValue<string>, quantity?: number | SecretValue<number>,
        currency?: number, quality?: number, locked?: boolean | SecretValue<boolean>,
    ]>;
    GetLootSourceInfo?(this: void, slot: number): LuaMultiReturn<[
        firstGuid?: string | SecretValue<string>, firstQuantity?: number | SecretValue<number>,
        secondGuid?: string | SecretValue<string>,
    ]>;
    LootSlot?(this: void, slot: number): void;
    GetLFGRoleUpdate?(this: void): LuaMultiReturn<[
        active: boolean | SecretValue<boolean>, firstRole: unknown, secondRole: unknown, thirdRole: unknown,
        fourthRole: unknown, isPvP?: boolean | SecretValue<boolean>,
    ]>;
    LFDRoleCheckPopup_GetRolesChecked?(this: void): LuaMultiReturn<[
        tank: boolean | SecretValue<boolean>, healer: boolean | SecretValue<boolean>, damage: boolean | SecretValue<boolean>,
    ]>;
    CompleteLFGRoleCheck?(this: void, accepted: boolean): boolean | undefined;
    GetLFGRoles?(this: void): LuaMultiReturn<[
        leader: boolean | SecretValue<boolean>, tank: boolean, healer: boolean, damage: boolean,
    ]>;
    SetLFGRoles?(this: void, leader: boolean, tank: boolean, healer: boolean, damage: boolean): void;
    SetPVPRoles?(this: void, tank: boolean, healer: boolean, damage: boolean): void;
    IsGuildMember?(this: void, guid: string): boolean;
    /** Sets the color of a chat type, such as `"WHISPER"`. The client updates `ChatTypeInfo` and fires `UPDATE_CHAT_COLOR`. */
    ChangeChatColor?(this: void, chatType: string, red: number, green: number, blue: number): void;
    /** Saves whether a chat window (by `ChatFrame` ID) is shown in the character's chat settings. */
    SetChatWindowShown?(this: void, windowId: number, shown: boolean): void;
    AcceptGroup?(this: void): void;
    CancelDuel?(this: void): void;
    CanCancelScene?(this: void): boolean;
    CancelScene?(this: void): void;
    CanMerchantRepair?(this: void): boolean;
    CanGuildBankRepair?(this: void): boolean;
    GetGuildBankMoney?(this: void): number;
    GetGuildBankWithdrawMoney?(this: void): number;
    GetMerchantNumItems?(this: void): number;
    GetMoneyString?(this: void, copper: number, separateThousands?: boolean): string;
    GetRepairAllCost?(this: void): LuaMultiReturn<[cost: number, canRepair: boolean]>;
    RepairAllItems?(this: void, guildBank?: boolean): void;
    GetNumMacros?(this: void): LuaMultiReturn<[account: number, character: number]>;
    GetMacroIndexByName?(this: void, name: string): number;
    GetMacroInfo?(this: void, macro: number | string): LuaMultiReturn<[name?: string, icon?: number, body?: string]>;
    CreateMacro?(this: void, name: string, icon: number | string, body: string, perCharacter: boolean): number | undefined;
    EditMacro?(this: void, index: number, name?: string, icon?: number | string, body?: string): number | undefined;
    PickupMacro?(this: void, macro: number | string): void;
    IsPlayerSpell?(this: void, spellID: number): boolean;
    SecureHandlerWrapScript(this: void, frame: SecureFrame, script: SecureScript, header: SecureFrame,
        preBody: string, postBody?: string): void;
    SecureHandlerUnwrapScript(this: void, frame: SecureFrame, script: SecureScript): LuaMultiReturn<[
        header?: SecureFrame, preBody?: string, postBody?: string,
    ]>;
    SecureHandlerSetFrameRef(this: void, frame: SecureFrame, label: string, reference: SecureFrame): void;
    SecureHandler_StateOnAttributeChanged(this: void, self: SecureFrame, name: string, value: unknown): void;
    RegisterStateDriver(this: void, frame: SecureFrame, state: string, macroCondition: string): void;
    UnregisterStateDriver(this: void, frame: SecureFrame, state: string): void;
    SetOverrideBindingClick(this: void, owner: SecureFrame, priority: boolean, key: string, button: string, mouseButton?: string): void;
    SetOverrideBinding?(this: void, owner: SecureFrame, priority: boolean, key: string, command?: string): void;
    // Action slots and key bindings. The client restricts several of these in combat.
    PickupAction?(this: void, slot: number): void;
    PlaceAction?(this: void, slot: number): void;
    GetActionInfo?(this: void, slot: number): LuaMultiReturn<[kind?: string | SecretValue<string>, id?: number | string | SecretValue<number | string>, subType?: string]>;
    IsModifiedClick?(this: void, action?: string): boolean;
    GetBindingKey?(this: void, command: string): LuaMultiReturn<[...keys: string[]]>;
    GetBindingAction?(this: void, key: string, checkOverride?: boolean): string;
    GetBindingText?(this: void, key: string, prefix?: string | boolean, abbreviate?: boolean): string;
    SetBinding?(this: void, key: string, command?: string, mode?: number): boolean;
    SaveBindings?(this: void, which: number): void;
    LoadBindings?(this: void, which: number): void;
    GetCurrentBindingSet?(this: void): number;
    // Pet and stance bars.
    GetPetActionInfo?(this: void, index: number): LuaMultiReturn<[name?: string, texture?: string | number, isToken?: boolean, isActive?: boolean,
        autoCastAllowed?: boolean, autoCastEnabled?: boolean, spellID?: number]>;
    GetPetActionCooldown?(this: void, index: number): LuaMultiReturn<[start?: number | SecretValue<number>, duration?: number | SecretValue<number>, enabled?: number]>;
    GetPetActionSlotUsable?(this: void, index: number): boolean;
    PetHasActionBar?(this: void): boolean;
    GetNumShapeshiftForms?(this: void): number;
    GetShapeshiftFormInfo?(this: void, index: number): LuaMultiReturn<[icon?: number | string, isActive?: boolean, isCastable?: boolean, spellID?: number]>;
    GetShapeshiftFormCooldown?(this: void, index: number): LuaMultiReturn<[start?: number | SecretValue<number>, duration?: number | SecretValue<number>, enabled?: number]>;
    GameTooltip_SetDefaultAnchor?(this: void, tooltip: object, parent: FrameParent): void;
    ClearOverrideBindings(this: void, owner: SecureFrame): void;
    geterrorhandler(this: void): (this: void, error: unknown) => void;
}

declare const _G: Omit<WoWGlobals, keyof LegacyGlobals | "C_SpecializationInfo" | "C_Traits" | "C_LFGList" | "C_NamePlate" | "C_PartyInfo" | "C_Timer" | "Constants" | "IsInGroup" | "UnitClass"> & LegacyGlobals & {
    // Forever exposes these before the 12.1.7 Retail export. Keep generated signatures when present.
    readonly C_SpecializationInfo: WoWGlobals["C_SpecializationInfo"] & Omit<{
        GetCombatConfigIDForSpecGroup?(this: void, groupIndex: number): number | undefined;
    }, keyof WoWGlobals["C_SpecializationInfo"]>;
    readonly C_Traits: WoWGlobals["C_Traits"] & Omit<{
        GetGroupDisplayInfoByTreeID?(this: void, treeID: number): { groupID: number; orderIndex: number }[] | undefined;
        GetGroupCurrencyInfo?(this: void, configID: number, groupIDs: number[]): {
            traitNodeGroupID: number;
            currencyInfos: { spent: number }[];
        }[] | undefined;
    }, keyof WoWGlobals["C_Traits"]>;
    readonly C_LFGList: WoWGlobals["C_LFGList"] & GroupFinderCatalog;
    readonly C_NamePlate: Omit<WoWGlobals["C_NamePlate"], "GetNamePlates"> & {
        GetNamePlates(this: void, includeForbidden?: boolean): unknown[];
    };
    readonly C_PartyInfo: WoWGlobals["C_PartyInfo"] & { InitiateRolePoll?(this: void): boolean | void };
    readonly C_Timer: TimerApi;
    readonly Constants: Omit<WoWGlobals["Constants"], "MacroConsts"> & {
        readonly MacroConsts?: { readonly MAX_ACCOUNT_MACROS?: number; readonly MAX_CHARACTER_MACROS?: number };
    };
    readonly UIParent: FrameParent;
    IsInGroup(this: void, category?: number): boolean;
    UnitClass(this: void, unit: UnitToken): UnitClassResult;
    // The client can return a token as a plain string, even when its documentation lists UnitToken.
    UnitClass<const Token extends string>(this: void, unit: Token & (string extends Token ? unknown : never)): UnitClassResult;
};
declare const issecretvalue: ((this: void, value: unknown) => boolean) | undefined;

/** Direct Lua API. Calls can still be restricted by the client. */
export const api = _G;

/** @internal FrameXML helpers available only after the model-scene scripts load. */
export const modelSceneGlobals = _G as typeof _G & {
    readonly CAMERA_TRANSITION_TYPE_IMMEDIATE?: number;
    readonly CAMERA_MODIFICATION_TYPE_DISCARD?: number;
    SetupPlayerForModelScene?(this: void, scene: object, actorName?: string, appearances?: readonly number[],
        sheatheWeapons?: boolean, autoDress?: boolean, hideWeapons?: boolean, useNativeForm?: boolean): void;
};

export function isSecret(value: unknown): boolean {
    const check = issecretvalue;
    return check !== undefined && check(value) === true;
}

export function reveal<T>(value: T | SecretValue<T> | undefined): T | undefined {
    return isSecret(value) ? undefined : value as T;
}

/** Read a client table only when both the value and the table contents are accessible. */
export function revealTable<Table extends object>(this: void, value: Table | SecretValue<Table> | undefined): Table | undefined {
    const table = reveal(value);
    if (table === undefined || typeof table !== "object") return;
    const canAccess = api.canaccesstable;
    if (canAccess !== undefined) return canAccess(table) ? table : undefined;
    const isRestricted = api.issecrettable;
    return isRestricted !== undefined && isRestricted(table) ? undefined : table;
}
