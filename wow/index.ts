import type { WoWApi } from "./contract";
import { api, isSecret, reveal } from "./native";
import { cvars } from "./cvars";
import { frameTiming } from "./frame-timing";
export { api, isSecret, reveal, revealTable } from "./native";
export { chatRestrictionChange, isAddonChatRestricted, isChatMessagingLocked } from "./chat-restrictions";
export { readableApi } from "./readable-api";
export { followCursor, hasCursorAction, readCursorAction, readCursorKind, type CursorAction } from "./cursor";
export type { ReadableSpellCooldown } from "./spell-cooldown";
export { nativeRef, secretSafeEquals } from "./secret-ref";
export { deepRef, structuralEquals } from "./structural-equals";
export type { LuaMultiReturn, SecretValue, UnitToken, WoWGlobals } from "./native";
export { createFrame, smoothStatusBarValue } from "./frames";
export { createFontCache, type FontCache, type FontCacheOptions, type FontObject, type FontOutline } from "./font-cache";
export { createLocaleFont } from "./locale-font";
export { createRoundedTextures, type MaskedStatusBarFill, type RoundedBorderCorner, type RoundedTextureOptions, type RoundedTextureResolverOptions, type RoundedTextures, type RoundedTextureSide } from "./rounded-texture";
export { createBarShade, type BarShade, type BarShadeOptions, type BarShadeStyle } from "./bar-shade";
export { createTextureLayer, tintTexture, setMaskPath, readTextureMask, setTextureAtlas, setTextureFile, setTextureFill } from "./texture-fill";
export { attachNameplateVisual, isNameplateVisualAvailable, parkNameplateVisual, reparentFrame } from "./reparent-frame";
export { attachNameplate, isNameplateSurfaceVisible, isStockNameplateCastShown, nameplateEventUnit, nameplateHost, nameplateMatches, nameplateOwnership, nameplateTokens,
    readNameplateVisibility, sameNameplateHost, type NameplateAttachment, type NativeNameplate, type NativeNameplateVisibility } from "./nameplate-host";
export { observeNameplateDriver } from "./nameplate-driver";
export { createNameplatesDriver, type NameplatesDriverAdapter, type NameplatesDriverSlot } from "./nameplates-driver";
export { defaultNameplatesDriverConfig, type NameplatesDriverConfig } from "./nameplates-driver-config";
export { muteNameplateLayer, nameplateEventCapturePending, nameplateLayerRestorePending, nameplateTakeoverMatches, refreshNameplatePaint,
    restoreNameplate, snapshotNameplate, suspendNameplate, type NameplatePaintLayer, type NameplateTakeover } from "./nameplate-takeover";
export { captureFrameEvents, captureReadableFrameEvents, indexFrameEvents, removeCapturedFrameEvents, restoreFrameEvents, supportedFrameEvents,
    supportsWoWEvent, verifyFrameEventsRemoved, type FrameEventSnapshot, type FrameEventSource } from "./frame-events";
export { bindContainedFrame, createContainedFrame } from "./contained-frame";
export { bindAbsolutePosition } from "./absolute-position";
export { matchesNativeAnchor, anchorNativeRegion, captureNativeAnchors, centerNativeFrameWithBaseMethods, fillNativeRegion, readNativeAnchor, restoreNativeAnchors,
    type NativeAnchor, type NativeAnchorPoint, type NativeAnchorRegion } from "./native-placement";
export { mountNativeWidthReserve, setNativeRightInset } from "./width-reserve";
export { createUnitMenuFallback, createSecureClickProxy } from "./secure-proxy";
export { createSecureUnitButton, type SecureUnitButtonOptions } from "./unit-button";
export { secureClickPassthrough, secureFlyout, secureKeyPress, secureToggle } from "./secure-clicks";
export type { SecureClickPassthroughOptions, SecureFlyoutAction, SecureFlyoutAttributes, SecureFlyoutInstallation, SecureFlyoutOptions,
    SecureFlyoutSide, SecureKeyPressInstallation, SecureKeyPressOptions, SecureKeyPressSettings, SecureToggleOptions } from "./secure-clicks";
export { secureActionPaging, stateDriver, type SecureActionPagingOptions, type StateDriverInstallation } from "./secure-state";
export { bindNativeSpellFlyout, type NativeSpellFlyout, type NativeSpellFlyoutOptions, type NativeSpellFlyoutSlot } from "./native-spell-flyout";
export { createSecureGroupHeader, type SecureGroupHeader, type SecureGroupLayout } from "./secure-group-header";
export { secureCommandShortcut, type SecureCommandShortcut, secureOverrideBindings, secureWindowShortcut, type SecureOverrideBindingInstallation, type SecureOverrideClick,
    type SecureWindowClick, type SecureWindowShortcut } from "./secure-bindings";
export { secureChildUpdateSnippet, secureSnippet, secureStateSnippet, wrapSecureSnippet, wrapSecureSnippets } from "./secure-snippet";
export type { SecureFrameHandle, SecureSnippet, SecureSnippetEvent, SecureSnippetOptions, SecureSnippetValue, WrapSecureSnippetOptions } from "./secure-snippet";
export type { SecureButton, SecureFrame, SecureInstallation, SecureOptions } from "./secure-transaction";
export { createProtectedLayoutUpdate, finishProtectedRestore, type ProtectedLayoutOptions, type ProtectedLayoutUpdate } from "./protected-layout";
export { fitStockBagRailArt, isStockRailButtonSelected, stockRailGlyphState, observeStockButtonRail, readStockButtonRail, readStockRailOrigin, relayoutStockButtonRail,
    type StockButtonRail, type StockButtonRailKind, type StockRailButton } from "./native-button-rail";
export { createNativeAlertContainerAnchor, type NativeAlertContainerAnchor } from "./alert-container-anchor";
export { useActionBarLayout, type ActionBarLayoutOptions, type ActionBarPosition } from "../src/action-bar-layout";
export { scheduleVisibleFrameUpdate } from "./visible-frame-job";
export { createFrameTicker, type FrameTicker } from "./frame-ticker";
export { castInterrupter, castNotInterruptible, getUnitCastDuration, readUnitCast } from "./unit-cast";
export type { UnitCast, UnitCastDuration, UnitCastEvent, UnitCastInterrupter } from "./unit-cast";
export { createCastClock, type CastClockOptions } from "./cast-clock";
export { createUnitCastController, useUnitCastEvents, useUnitCastBar, type CastController, type UnitCastBarOptions } from "./unit-cast-bar";
export { castTimeMS, interruptedCast, presentCast, readCastDisplay, type CastDisplay, type CastLatency, type CastTone } from "./cast-display";
export { readCooldownTiming, type CooldownTiming } from "./cooldown-timing";
export { paintCastInterruption, paintCastSpell, type CastSpellDisplay } from "./cast-text";
export { renderUnitHealthText, renderUnitHealthTextSlot, type UnitHealthTextMode, type UnitHealthTextOptions } from "./unit-health-text";
export { readUnitPowerType, type UnitPowerType } from "./unit-power";
export { readUnitNames, paintUnitName, type UnitNames } from "./unit-name";
export { paintUnitPortrait } from "./unit-art";
export type { AnimationGroup, NativeAnimationKind, NativeAnimationOf, BackdropFrame, BackdropInfo, Button, FontString, Frame, FrameEventRegistration, FrameMap, MaskTexture, FrameType, FrameParent, MinimapFrame,
    Region, StatusBar, Texture } from "./frames";
export { asTexture, canAccessRegion, canWriteRegion, isCombatLocked, isProtectedRegion, isUnprotectedRegion, readFontPath, readFrameHeight, readFrameLocalScale, readFrameScale, readFrameShown, readFrameVisible, readFrameWidth,
    setFrameEventListening } from "./frame-access";
export { readItemId, visitBagItems, visitCollectedToys, visitPlayerSpells } from "./action-catalog";
export { readInboxSales, type InboxSale } from "./inbox-sales";
/** Throttle, key availability, dispatch and paging for manual auction searches. */
export { auctionSearchReady, auctionSearchComplete, auctionKeyReady, sendAuctionSearch, requestAuctionPage } from "./auction-search";
export { readAuctionBuyouts, readAuctionPricePreview, type AuctionBuyout, type AuctionPricePreview } from "./auction-buyouts";
export { readLootReceipt, type LootReceipt } from "./loot-receipt";
export { readLootWindowItems, type LootWindowItem } from "./loot-window";
export { readBagContainer, readBagContainerDelta, readBagItemDetails, readBagItemLocation, readBagSlot, readCharacterBankBagIds, readEquippedBagIds, readKeyringBagId,
    requestBagItemDetails, type BagContainer, type BagItemDetails, type BagItemSlot, type BagSlot } from "./bag-containers";
export { createBagSlotInputPool, type BagSlotInputPool } from "./bag-slot-inputs";
export { attachStockBagWindow, setStockBagsOpen, type BagWindowLease } from "./bag-window";
export { attachStockBagBar, type BagBarAppearance } from "./bag-bar";
export { hasNativeChatBubbles, observeNativeKeyring, observeNativeLootToasts, observeNativeMenuFrames, readNativeChatBubbleText,
    readNativeKeyring, visitNativeChatBubbles, visitNativeHudWidgetBars, visitNativeLootToasts, visitNativeMenuBackdrops } from "./native-transient-windows";
export { attachStockCharacterBank, canViewCharacterBank, closeCharacterBank } from "./character-bank-window";
export { isBagCursorEmpty, readBagSlotCooldown } from "./bag-containers";
export { canUseCharacterBank, requestPhysicalBagSort } from "./bag-operations";
export { observeBagItemTooltip, observeItemTooltipRows, refreshBagItemTooltip } from "./bag-tooltip";
export { isBagMerchantOpen, pickUpMerchantBagSlot, readBagVendorOffer, readBagVendorSoldCount, readJunkVendorOffers, resetBagSellCursor, sellBagVendorOffer,
    showBagSellCursor, type BagVendorOffer } from "./bag-merchant";
export { createEvents } from "./events";
export { createEventDispatcher, type EventDispatcherFrame, type EventDispatchTiming } from "./event-dispatcher";
export { frameTiming } from "./frame-timing";
export { startAddon, type AddonContext, type AddonStart, type AddonStartOptions } from "./addon";
export { attachView, useAttachedView, type AttachedView } from "./attached-view";
export { moduleEvents, OnEvent } from "./module-events";
export { devMark, devViewInput, readDevGauges, registerDevGauge, setDevMarkSink, setDevViewTiming } from "./dev-mark";
export {
    observeFrameDurations, readClientFrameCosts, readLiveAddonCpu, readLuaHeapKib, readPreciseTimeMs, readServerClockSeconds,
    type AddonFrameCost, type ClientFrameCost, type LiveAddonCpu,
} from "./profiler";
export { hookButtonClick, hookScript, hookSecureFunction, hookSecureMethod, hookSecureNamespace, watchFrameExtent } from "./native-hooks";
export { createSpecialWindowProxy, type SpecialWindowProxy } from "./special-window";
export { createElementEventCoordinator, type ElementEventCoordinator } from "./element-event-coordinator";
export type { ElementTooltipPort, NativeElementEventHost } from "./element-events";
export { createClassColorLookup, readClassColor, type ClassColorLookup } from "./class-colors";
export { bindAuraDispelTexture, bindAuraShownAnimation, prepareAuraAnimation, clearAuraAnimation, type PreparedAuraAnimation, configureAuraMouse } from "./aura-button";
export type { AuraDispelColorMap, AuraDispelTextureOptions, AuraTooltipMode } from "./aura-button";
export { createAuraContainer, readProcessedAuraTypes } from "./aura-container";
export { useAuraPreparation, type AuraPreparationGroup, type AuraPreparationOptions } from "./aura-preparation";
export { mountAuraButton, prepareAuraButton, type AuraButtonLayout, type AuraButtonRegions } from "./aura-view";
export { bindAuraDurationText, bindAuraStackText, setAuraCountdownFormat, type AuraDurationTextOptions, type AuraStackTextOptions } from "./aura-countdown";
export { createAuraSlot, type AuraSlot, type AuraSlotOptions } from "./aura-slot";
export { createHealPrediction, type HealPrediction, type HealPredictionLook, type HealPredictionOptions, type HealPredictionStyle } from "./heal-prediction";
export { openColorPicker, type ColorPickerOptions } from "./color-picker";
export type { AuraButton, AuraCandidateFilters, AuraContainer, AuraContainerGroup, AuraContainerOptions, AuraContainerSlot, AuraFlowLayout,
    AuraGroupFilter, AuraGroupSort } from "./aura-container";
export { anchorAuraFollower, setAuraFollowerCeiling } from "./aura-follower";
export { findSlashCommand } from "./commands";
export { macroBook } from "./macro-book";
export { createWoWCVars, cvars, rawCVars } from "./cvars";
export type { WoWCVarEntry, WoWCVarInfo, WoWRawCVars } from "./cvars";
export { wowCVarSchema } from "./cvar-schema";
export type { WoWCVarName, WoWCVarSchema, WoWCVarValue } from "./cvar-schema";
export { configureAnimations, createAnimation, createTicker, playWhileVisible, useAnimation, useAnimationWhile } from "./animation";
export type { AnimationControl, AnimationDefaults, AnimationPlayback, AnimationRef, AnimationRefOptions, AnimationTarget, MotionMode,
    NativeAnimationOptions, PlayOptions, StepPatch, TargetOf, Ticker } from "./animation";
export { createStatusBarWriter, statusBarValue, type StatusBarWriterOptions } from "./status-bar";
export { cooldownDuration } from "./cooldown-duration";
export { applyFrameScale, mountNativeRangeArt, setMountProfiler, type MountProfiler } from "./view";
export type { NativeRootLayer, NativeViewOptions } from "./view";
export type { NativeLayoutDiagnostics } from "./layout-view";
export type { FrameStrata } from "./frame-layer";
export { setScrollOffset, watchScrollRange, type CreateScrollArea, type ScrollArea } from "./scroll-view";
export { readPopoverPlacement, readScrollViewportSpace, type PopoverPlacementOptions, type PopoverTrigger } from "./scroll-geometry";
export { createScrollMotion, type ScrollMotionOptions } from "../animation/scroll-motion";
export { protect, protectResult } from "./protect";
export { luaString } from "./lua-string";
export { physicalPixel, physicalPixelScale, snapPixel, useFramePixel, watchDisplayMetrics } from "./pixel";
export { attachPixelPanel, prepareNativePanel, type PixelPanelCorner, type PixelPanelStyle } from "./pixel-panel";
export { createNativeWindowSkin, createNativeSkinUpdates, type NativeSkinPasses, inspectNativeSkinRegion, isNativeSkinTexture, readNativeSkinRegion, readNativeTextColor, type NativeSkinGlyph, type NativeSkinSurface, type NativeSkinText,
    type NativeWindowSkin, type NativeSkinEditBox } from "./native-window-skin";
export type { NativeButtonChromeOptions, NativeButtonChromeStyle } from "./native-button-chrome";
export type { NativeControlPlacement } from "./native-control-placement";
export { visitNativeFramePool } from "./native-frame-pool";
export { inspectNativeRegionChildOf, visitNativeFontStrings, visitNativeTextureAtlases, visitNativeTextureFile, visitNativeTextureLayers } from "./native-window-art";
export { readEquippedItem, readEquippedItemLevel, readEquippedItemQuality, readPlayerEquippedItemLevel, readInspectEquippedItemLevel,
    readItemLevelColor, readItemQualityColor } from "./equipment-item-level";
export { closeGameMenu, createGameMenuButtonPaint, observeGameMenuLayout, readGameMenuButtonHeight, readGameMenuFooterClearance,
    visitGameMenuButtons, type GameMenuButtonStyles, type PaintGameMenuButtons } from "./game-menu";
export { createNativeGameMenuLayout, markGameMenuDecoration, type GameMenuLayoutOptions, type NativeGameMenuLayout } from "./game-menu-layout";
export { NativeButton, type NativeButtonProps, type NativeButtonSource, type NativeButtonViewProps } from "./native-button";
export {
    GameMenuFrame, GameMenuParameters, GameMenuShop, GameMenuAddOns, GameMenuEditMode, GameMenuWhatsNew, GameMenuRatings,
    GameMenuSupport, GameMenuMacros, GameMenuRewards, GameMenuExternalEvent, GameMenuLogout, GameMenuExit, GameMenuReturn,
    MicroMenu, MicroMenuCharacter, MicroMenuProfessions, MicroMenuSpellbook, MicroMenuTalents, MicroMenuLegacy, MicroMenuAchievements,
    MicroMenuQuestLog, MicroMenuHousing, MicroMenuGuild, MicroMenuSocial, MicroMenuDungeonFinder, MicroMenuPvP, MicroMenuCollections,
    MicroMenuAdventureGuide, MicroMenuHelp, MicroMenuShop, MicroMenuGameMenu,
    BagsBar, BagsBackpack, BagsExpand, BagsFirst, BagsSecond, BagsThird, BagsFourth, BagsReagent, BagsKeyring,
} from "./native-menu-components";
export { observeNativePageRows, observeNativeMinimalScrollbar, observeNativeScrollRows, paintNativeMinimalScrollbar, visitNativePageRows,
    visitNativeScrollRows } from "./native-scroll-list";
export { observeNativePanelTabs, observeNativeTabSystem, paintNativePanelTabs, paintNativeTabSystem,
    paintNativeModeTab, paintNativeSideTabs, readNativeModeTabs, shadeNativeTabSystem,
    shadeNativeCheckTabs, shadeNativePanelTabs, type NativeModeTab, type NativeTabAppearance, type NativeTabStyles } from "./native-tab-skin";
export { formatWoWNumber } from "./number-format";
export { clampWoWNumber } from "./number-input";
export { formatMapCoordinates, readPlayerMapPosition } from "./map-position";
export { forEachRecordEntry, rawField, setRawField, weakKeys } from "./lua-table";
export { savedVariablesStorage, type SavedRecord, type SavedValue, type SavedVariablesOptions, type SavedVariablesStorage } from "./saved-variables";
export { usePlugins, type KumiPlugins, type PluginId, type PluginInfo, type PluginServices, type PluginStatus } from "./plugins";
export { useViewHost, useWindow, type AppTheme } from "./app-ui";
export { onCleanup, tryUseEvent, useCombat, useEvent, useEvents, useNow, useScreenSize, useSlashCommand } from "./hooks";
export { useHotkeys, type FrameHotkeyOptions, type GlobalHotkeyOptions, type HotkeyActions } from "./hotkeys";
export { useKeyCapture, type KeyCaptureOptions } from "./key-capture";
export type { EventApi, EventOptions, EventScope, WoWEvent, WoWEventMap } from "./contract";

declare const DoReadyCheck: ((this: void) => void) | undefined;

export { clock } from "./clock";
export { readOnTaxi, watchTaxiSelection, watchTaxiEarlyLanding, type TaxiSelection } from "./taxi";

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

export { readUnitRange, drawUnitRangeAlpha, type UnitRange } from "./unit-range";
export { readRaidMarker, hasRaidMarker, paintRaidMarker, raidMarkerTexture, type RaidMarkerIndex } from "./raid-marker";
export { readUnitThreatDetails, type UnitThreatDetails } from "./unit-threat";
export { createNativeTooltipPort } from "./native-tooltip";

/** Minimap launcher placement and drag lifecycle. */
export { readMinimap, minimapOffset, bindMinimapButton, type MinimapDirection, type MinimapDragOptions } from "./minimap";
export {readActionContents, readActionCooldown, readActionChargeCooldown, readActionCount, readActionHasCharges, readActionUsability, readActionInRange, readBindingKeys, readKeyText,type ActionCount,type ActionSlotSnapshot,type ActionUsability} from "./action-read";
export { secureAttributes, type SecureAttribute } from "./secure-attributes";
export { threatPercent } from "./unit-indicators";
export { drawUnitPrediction, hasUnitPrediction } from "./unit-prediction";
export { useFps, useMs, usePerformanceSource } from "./performance";
export { readMapArtLayer } from "./map-art";
export { dressingRoomVisible, previewItemAppearance } from "./item-preview";
export { createDressingScene, type DressingFraming, type DressingOutcome, type DressingPiece, type DressingScene } from "./dressing-scene";
