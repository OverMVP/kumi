# SDK map

Raw patterns that a project should not write by hand, and the SDK API that replaces each one. The list is a starting point. Before you say a helper exists or does not exist, search `wow/index.ts` (in an addon, `node_modules/@overmvp/kumi/wow/index.ts`) and read the helper's source.

| Raw code in a project | SDK API |
| --- | --- |
| `InCombatLockdown()` checks | `canWriteRegion(frame)` before a frame write. `isCombatLocked()` for the state. `useCombat()` in stores and components |
| `IsProtected()` checks | `canWriteRegion`, `isProtectedRegion`, `isUnprotectedRegion` |
| `IsForbidden()` checks | `canAccessRegion` |
| `GetPoint` loops, saved anchor tables | `captureNativeAnchors`, `restoreNativeAnchors`, `readNativeAnchor` |
| `SetPoint`, `ClearAllPoints` + `SetPoint` | `anchorNativeRegion` |
| `SetAllPoints` | `fillNativeRegion` |
| `GetWidth`, `GetHeight`, `GetScale`, `IsShown` reads | `readFrameWidth`, `readFrameHeight`, `readFrameScale`, `readFrameShown` |
| `OnSizeChanged` hooks for one frame's size | `watchFrameExtent` |
| `HookScript`, `hooksecurefunc`, click hooks | `hookScript`, `hookSecureFunction`, `hookSecureMethod`, `hookButtonClick`, each with a scope |
| `SetParent` for nameplate visuals | `attachNameplateVisual`, `reparentFrame` |
| `issecretvalue`, `type()` probing of secrets | `isSecret`, `reveal`, `readableApi`, `secretSafeEquals`, `nativeRef` |
| `_G` lookups | `rawField`, `setRawField`, only in `api/` |
| SavedVariables tables | Store `persist`, `savedVariablesStorage` |
| `GetCVar`, `SetCVar` | `cvars`, `rawCVars` |
| `OnUpdate` scripts | `createFrameTicker`, `createTicker`, `useNow`, `useAnimationWhile` |
| Event frames with `RegisterEvent` | `useEvent`, `@OnEvent`, `createEvents`, `createEventDispatcher`, `tryUseEvent` |
| Pixel math from `GetEffectiveScale` or screen height | `physicalPixel`, `physicalPixelScale`, `snapPixel`, `useFramePixel`, `watchDisplayMetrics` |
| Rounded panels from textures | `attachPixelPanel` (with `borderOpacity`), `createRoundedTextures` |
| `RAID_CLASS_COLORS` | `readClassColor`, `createClassColorLookup` |
| Number abbreviations and number input limits | `formatWoWNumber`, `clampWoWNumber` |
| Cooldown math | `readCooldownTiming`, `cooldownDuration` |
| Unit cast reads | `readUnitCast`, `getUnitCastDuration`, `createCastClock` |
| Secure attributes and restricted snippets | `secureSnippet`, `secureStateSnippet`, `stateDriver`, `secureClickPassthrough`, `secureOverrideBindings` |
| `SetAtlas`, tiled textures | `setTextureAtlas`, `setTextureFill` |
| Font objects and paths | `createFontCache`, `createLocaleFont`, `readFontPath` |
| Hex color parsing | `hexToRGB`, `hexToRGBA`, `rgbaToHex` from `@kumi/utils` |
| Slash commands | `useSlashCommand`, `findSlashCommand` |
| Keyboard shortcuts and key capture | `useHotkeys`, `useKeyCapture` |
| The color picker | `openColorPicker` |
| Map coordinates | `readPlayerMapPosition`, `formatMapCoordinates` |

## Signs that code belongs in the SDK

- It calls the game and two features need it, or a fresh project would need it.
- It handles secret values, protection, combat or taint in a general way.
- It works around a missing SDK option, for example by reaching into regions the SDK created.
- It declares types for client API that the generated declarations lack.

Propose the API in the report: its name, its parameters, the module in `wow/` and the call sites it would replace. Changes to the SDK go through an SDK branch, docs, a Lua fixture and the changelog.
