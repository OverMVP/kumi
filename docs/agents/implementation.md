# SDK implementation notes

Use the public [developer examples](../examples.md) for normal addon work. These notes describe internal contracts when editing the SDK.

| Area | Source and reference |
| --- | --- |
| Native compiler and packaging | [TypeScript frontend](../../builder/src/project-front.mjs) · [Rust backend](../../builder/src/compiler.rs) · [Bundle contract](../shared-lua-runtime.md) |
| JSX, scopes, DI and stores | [Core](../../src) · [State](../../state) · [Module guide](../modules.md) |
| WoW and protected frames | [Native adapter](../../wow) · [Protected layout](../protected-layout.md) |
| Compatibility and history | [TSTL checks](tstl-compatibility.md) · [Retired branches](retired-branches.md) |

## Working rules

- Follow [the shared Lua runtime contract](../shared-lua-runtime.md) when generating or loading addon bundles.
- Resolve addon routes and ambient UI declarations from a source root selected by the addon entry. A project with entries in `src/app` can build from its own repository root. Older nested projects still use `dev/uikit/src`.
- Keep the npm artifact limited to the public SDK, compiler inputs, CLI, and starter template. Keep Cargo outputs and addon builds outside the publish inventory. Check the packed artifact by initializing and compiling a standalone addon.
- Native compilation rejects ambient values without a verified host binding. Check actual native calls and scoped cleanup in the Lua 5.1 regressions before adding an adapter to the compiled surface.

- Keep TSX, reactive scheduling, context, and themes in `src/`. It has no game, DOM, or addon dependencies.
- Expose stores in `@kumi/state`, form controllers in `@kumi/form`, and route matching in `@kumi/router`.
- Import reactive primitives by name from `@kumi/state`. Mount component setup with its reactive scope and use a service scope for long-lived subscriptions.
- Use `createNode` with an application-owned schema for settings pages. Addon page, section, and tab descriptors belong in the addon.
- Compose custom button contents with JSX children on an unstyled native button. Use pointer events for hover feedback.
- Keep text input focus and Enter/Escape callbacks in the JSX contract. Let hosts extend mounted EditBoxes with scoped native integrations through the renderer's `input` hook.
- Use manual native bindings for pooled widgets whose host commits each recycled item in one callback. Flush bindings before changing the click target.
- In a manual button paint pass, apply checked and disabled flags before evaluating the paint and opacity they select.
- Describe native animations as data in `animation/` (`@kumi/animation`) and build them with `createAnimation` in `wow/animation.ts`. Create one group per region and replay it. All steps use order 1 with start delays. Validate plans before native calls and return `Result`. Bake keyframe cycles with `cycleAnimation`. In TSX attach animations with `useAnimation(spec).ref`; the renderer passes typed native handles to element refs after mount and nothing on release. Rotation and flipbooks type-check only on textures. Inside component setup `createAnimation` and `createTicker` use `currentScope()` when no scope is given. Keep presets in `animation/presets.ts` and return them to their start so loops do not drift. Keep scripts off regions the client shows with restricted values: no `onFinish` or `playWhileVisible` there. Reduced motion freezes loops on their first pose and finishes one-shots at once. Run animation and core behavior fixtures with `npm run test:lua` for compatibility and use the native fixture for compiler changes.

- Use `createColorTransitions` for ordinary RGBA interpolation through the owning runtime frame budget. Validate inputs before scheduling and read the clock through the runtime protection boundary. Keep native color reads, restricted values and theme policy in the caller.
- Preserve the active transition order during a step and the snapshot of keys during a flush. A paint may schedule a new transition, which belongs to the next pass.
- Share one class-color lookup across host consumers. Use the readable tuple for arithmetic and comparison. Forward native channels only to permitted native setters. Keep the fallback palette in the host.
- Keep reusable WoW font objects in `createFontCache` and refresh them in place after the host changes its font paths or scale. Use a unique name prefix per cache. The host owns palette and text roles.
- Use `createRoundedTextures` for native nine-slice art. Supply the supported radii and square fallback from the addon. Provide an asset directory or a resolver that returns the exact variant as a native path or FileID. Return undefined for absent variants so the helper can try the next candidate. Keep theme tokens and texture ownership markers in the host. Bind a status bar fill to a mask fixed to the full bar. Pass its current mask to overlays that share its shape.
- Keep the core in `src/`. It owns TSX, state, scheduling, themes, and route matching. It has no game, DOM, or addon dependencies.
- Keep computed evaluation lazy. Report re-entry with the dependency chain and keep failed dependency reads eligible for invalidation. Keep unrelated jobs running when a job fails.
- Name computed bindings when a missing reactive scope should identify the owning component and field.
- Schedule reactive bindings and native jobs on the same frame budget. Use stable job keys and yield long operations at explicit boundaries. Start an independent cause for external invalidations. Limit repeated runs along the active causal chain and keep the native frame budget and tick ordering shared.
- Rotate eligible frame lanes within the same budget while retaining FIFO within each lane. Use the existing runtime frame jobs for host compatibility and leave diagnostic stepping explicit and non-reentrant.
- Let hosts style native checkboxes and sliders through the optional `checkbox` and `range` view options, as with `input`. Keep the stock template when they are omitted.
- Let hosts style native dropdowns through the optional `listbox` view option and an edit box placeholder through the optional `hint` argument of `input`. Keep the stock template when they are omitted.
- Distinguish read-only layout ancestry from the region and anchor used for geometry. Recheck inherited protection and anchoring capability before geometry or visibility writes. Resume deferred writes through the existing protected layout queue.
- Let nextTick wait for the reactive work already pending and its descendants. Later external invalidations use a new batch. Run ready callbacks in order under the same normal frame budget.
- Lay out `cssFlow` views as a browser does: frames default to `display: block`, text to `inline`, native controls to `inline-block`; inline runs wrap in anonymous line boxes; `position` takes `static`, `relative` and `absolute` (the parent is the containing block); sizes take percentages. Keep `anchor` as the explicit escape hatch that leaves the flow. Keep the solver in `src/flex-layout.ts` pure and covered by node tests. See [Native CSS](../css-v1.md#css-flow).
- Map native `style.zIndex` to parent-relative frame levels and OVERLAY sublevels. Let hosts choose the native view’s root strata and optional absolute level through `mountNative`’s `rootLayer` option. Keep JSX `zIndex` local to the layout. Include the shared Sass layer mixin in project templates.
- Bind layout and opacity at the region level. The host handles class styling. Compose transition opacity with the bound base opacity.
- Use `Result` for public operations that can fail. Keep exception syntax out of `src/` and `wow/`. Adapt native exceptions through `wow/protect.ts`.
- Start a WoW addon with `startAddon(AppModule)`. The handle owns the runtime, module scopes, native dispatcher, and activation result. Use immediate activation with the existing container and driver when an addon provides its own lifecycle.
- Put typed native calls and frame wrappers in `wow/`. The core stays platform independent. Share contracts with browser mocks through type imports.
- Use the optional `createButton` factory in `mountNative` for host-owned button art. The factory supplies a native Button and attaches its label with `SetFontString`. Kumi applies layout, enabled state, value, and action bindings. Keep unstyled buttons on the plain native path.
- Use `hookScript` and `hookSecureMethod` for scoped post-hooks on native frames. Capture a scope during setup for later callbacks, and leave the original script or method intact. See [Scoped native hooks](../native-hooks.md).
- Use one `createSpecialWindowProxy` per window manager. Keep window roots unnamed by this feature and arm the proxy from the current top entry. Registration and cleanup run beyond the active native stack. See [Scoped special windows](../special-window.md).
- Share one `createElementEventCoordinator` across an application's native mounts and bundles. Use transient layers for popovers, and window layers for persistent panels. Element bindings use scoped post-hooks for protected frames and foreign scripts. Queue protected installations and input flag cleanup. Supply the tooltip port from the host. See [Native element events](../element-events.md).
- Use `nodeRef` for logical native view traversal. Preserve JSX ancestry across portals and stable keyed rows. Materialize node handles on demand and reuse ordered child snapshots until a branch changes. Retire logical branches with their scopes. Treat missing and secret rectangles as unavailable. Keep native handles at service boundaries. See [Mounted element nodes](../element-nodes.md).
- Compile CSS state variants to paint-only rules. Reuse the native interaction scripts and scoped color transitions, and leave layout writes out of paint changes. Reserve `:hover` for interactive UI because it enables native mouse motion. See [State styles](../style-states.md).
- Apply authored native image `color` as a texture tint. Resolve live CSS variables and let active state colors take precedence. Capture the host tint before the first CSS write and restore the original channels when CSS stops supplying a color.
- Let a native image with `inheritColor` use the resolved color of its logical parent, including live CSS variables and active states. Give an authored image color priority.
- Use an image's `verticalGradient` for a native bottom-to-top RGBA fill with an explicit solid fallback. Keep geometry in its layout and leave the CSS grammar unchanged.
- Keep button `:disabled` paint synchronized with native enable and disable scripts as well as declarative bindings. Keep the common signature last in scoped script hook overloads for callers that extract its parameter types.
- Flush a manually batched button or edit box subtree when native interaction changes its paint state. Keep inherited text and image colors live through state token resolution.
- Bind an optional positive native `rootScale` independently of the view's manual content queue. Keep root layout dimensions in the view's own coordinates.
- Use `unanchoredRoot` when the host owns a native view's root anchors. It skips only the implicit root anchor.
- Use `checkboxSkin` for decorative CheckButton children and CSS. Keep checked and enabled input on the native control.
- Use `rangeSkin` to decorate the native slider's track, fill and thumb. Keep input and thumb travel in the native slider.
- Use `mountNativeRangeArt` to decorate a host-owned horizontal Slider without taking over its scripts or backdrop. Let the art own its native thumb until release.
- Use `listboxSkin` to style a native dropdown. The client owns the menu, selected text and input scripts.
- Use `inputSkin` for standard edit box CSS and placeholder styling. Unstyled boxes keep their authored surface and insets.
- Use `borrowedSlot` for replaceable caller-owned frames with CSS absolute placement. The slot keeps the frame's own dimensions and paint. A placement-only slot can update one right inset without replacing its logical child.
  Confirm an explicit detach before releasing the slot. Scope disposal always drops the attachment.
  A placement-only request leaves Show and Hide under the caller's ownership.
- Use `nativePixelSnap={false}` for image regions whose measured geometry already accounts for physical pixels.
- Use `nativeDesaturated` to bind a native texture's grayscale state without changing the source asset or remounting a retained keyed row.
- Use `nativeMaxLines` when a wrapping FontString should display a bounded number of lines. CSS `nowrap` still takes precedence.
- Use `nativeTextSpacing` and `nativeTextVerticalAlign` for explicitly authored FontString line gaps and vertical justification. Apply them after host font setup and preserve native defaults for other text.
- Use `textStartAfter` for centered absolute text with left/right insets that follows a native target's right edge. The text's right edge remains with its parent.
- Use `textEndBefore` for centered absolute text whose right edge follows a native FontString's left edge. An empty target keeps the text's single left anchor. Restore the last applied anchors when an update fails.
- Use `frameEndBefore` for a centered absolute frame with a single right anchor that follows a native FontString's left edge. An empty target keeps that anchor on the parent.
- Use `buttonStartAfter` for a fixed-size absolute button with a single left or top-left anchor relative to a native target. An unstyled button can opt into `nativeRoundedArt` for a decorative fill and border.
- Mount an unstyled button as the root of `mountNative` when the button itself must be the direct child and returned frame. Root layer and root scale stay with frame roots. Use `unanchoredRoot` for either root kind when the host owns placement.
- Use `rootBackdrop` when the frame root must carry BackdropTemplate or a global native name. The renderer still owns the frame's mount and disposal.
- Bind an image's `verticalGradient` to a ref when its colors change with the theme. The native renderer keeps the same Texture and uses the solid fallback if gradient support is absent.
- Use `regionsOnly` to mount text or images directly on a caller-owned frame. The view owns the created regions and preserves the parent's geometry and visibility on disposal.
- Use an optional `Slot` when the host may legitimately omit its widget. An empty optional slot creates no native region or logical node.
- Use `inheritedTextColorDuration` to supply timing for FontStrings that inherit a button's CSS color. Paint initial, hidden and reduced-motion colors immediately. Retarget a visible active transition on theme changes and otherwise apply the new theme color immediately. Keep image tint independent of text interpolation.
- Use `buttonPaintStateChanged` to observe a button's native CSS input changes even when the paint is unchanged. For images with `inheritColor`, an explicitly supplied local color variable that resolves to no value falls back to inherited color.
- Use `nativeRoundedArt` for a CSS color fill and optional uniform 1px border that need the host's nine-slice textures. A zero radius uses the host's square artwork.
- An unstyled edit box can be mounted as a native root. An explicit `inputSkin.unstyled` styles it without loading the input template. `emptyCaption` keeps a native caption for an authored empty placeholder.
- Use `buttonPaintMotion` to time a native button's CSS surface and foreground. Increment its repaint revision to apply its current colors immediately. Retarget running colors when the palette changes.
  The art border overlays the frame. Only authored padding insets its contents.
- Use `propagateClicks={false}` to capture clicks on a native hit region with or without a click handler.
- Use a frame's optional `nativeScale` binding to scale its native subtree. Apply it in the frame's binding scope and give an explicit host `rootScale` priority on the root.
- Use `applyFrameScale` for one-shot scaling of an existing native frame. It applies the same checks as view scale bindings.
- Use `bindContainedFrame` to center borrowed frames and refit when the current frame or its declared host changes size. Leave selection, visibility and disposal of the borrowed frame with its owner.
- Use `createContainedFrame` for explicitly supplied previews. Capture a growth limit from the supplier's own scale before applying fit and keep that limit across geometry changes.
- Use `centerOnly` when the borrowed preview keeps its own dimensions and inherits the holder's scale. No size hooks are needed for that placement.
- Use `setNativeRightInset` to replace only the right point of an existing native region. Use `mountNativeWidthReserve` for caller-owned controls whose holder follows the control width. Keep the reservation policy in the host.
- Apply authored padding and text color to unstyled native edit boxes. Capture text insets after host setup and restore them when CSS padding stops applying. Keep template defaults for edit boxes without these styles.
- Apply authored `text-align` to native edit boxes after host setup. Keep the host's horizontal alignment when the edit box has no authored alignment.
- Preserve the alpha byte in live CSS color tokens when painting plain backgrounds, rounded surfaces and borders, including state transitions. Keep surface alpha separate from text and control opacity.
- Apply status bar `color` to the fill through `SetStatusBarColor`. Retain the host's readable tint before the first CSS write and restore it when the CSS color clears. Leave the host tint alone when it cannot be saved.
- Keep the CSS state property allowlist in `builder/style-states.mjs`. Reuse it for admission and preserve the value handling of each builder call path.
- Compile native CSS classes with typed fallbacks, preserve scalar padding defaults, normalize class names in JSX, and bind only the token-backed paint and geometry fields. Keep overflow topology fixed and pass secret text straight to the client. Use exact sliced art for supported fixed CSS fills and one-pixel borders. Keep rounded masks for background images and for borders that need clipping or fallback geometry. See [Native CSS](../css-v1.md).
- Native textures and masks accept a file path or numeric FileID. Import the corresponding region types from `@kumi/wow`.

- Create protected unit controls with `createSecureUnitButton` in `wow/`. Keep Blizzard targeting, right-click menus and optional ping support on secure attributes. Build or reconfigure those buttons outside combat. Use scoped protected layout updates to reconcile current geometry and visibility after lockdown. Unreadable or non-boolean lockdown state keeps the request waiting. See [Protected layout](../protected-layout.md).
- Install common protected click actions, flyouts, paging, state drivers and temporary click bindings through the typed `@kumi/wow` builders. Keep their restricted Lua in `wow/` and their active settings in the addon. Use the protected layout queue for setup and reconfiguration. Let the builder release its native installation through the owning frame budget if the scope closes in combat. See [Secure builders](../secure-builders.md).
- Use `secureTargetVisibility` for an accessible native frame with a separate Kumi-owned state controller. The builder queues combat changes and restores the target's visibility on release.
- Use direct `secureSnippet` calls from `@kumi/wow` for application-specific restricted handlers. Declare refs in the call and pass its descriptor to the typed installer. Read changing data from secure attributes and keep persistent data ownership in the caller. See [Compiled snippets](../secure-builders.md#compiled-snippets).
- Import native frame, region, and animation types from `@kumi/wow`. Use `canAccessRegion` and `setFrameEventListening` when working with Blizzard-owned frame subscriptions. Keep template-specific properties in the addon.
- Keep the backdrop mixin methods on `BackdropFrame`. The literal `"BackdropTemplate"` overload preserves the original frame kind. Backdrop color getters return zero values or four potentially restricted channels. Reveal the channels before comparison or restore through the mixin setters.
- Keep tooltip ownership and optional item ID methods in the native GameTooltip type. Preserve secret text in its `SetText` signature.
- Read casts through the WoW adapter. Keep duration objects and secret fields opaque. Include the empower hold in the duration and add it to fallback timestamps only when the hold and end time are readable. Use `createCastClock` for native fills and update the bar at frame rate only for readable fallback timestamps. Cast clocks can skip duration text and leave the view visible until the host handles a stop event.
- Use `paintCastSpell` to send secret names and icons to protected native setters, with spell ID lookup and ordinary assets as fallbacks. `createCastClock` can notify its host once when a numeric fallback runs out.
- Use `paintCastInterruption` for interrupted cast labels. Pass secret names unchanged to the native formatter and use the localized label when the name is unavailable.
- Use the typed legacy group size and inventory calls in `wow/native.ts`. Reveal both optional durability values before arithmetic. Equipped item textures can be file IDs or paths, and may be unavailable or restricted.
- Pass restricted numeric values directly to native status bar setters. For JSX status bars, wrap restricted values with `statusBarValue`. Use `nativeRef` for a raw client value that may be secret and `secretSafeEquals` when watching that raw value. Read restricted values through `reveal` before arithmetic or comparisons, including values in `OnValueChanged`.
- Use `createBarShade` for a gradient attached to the moving edge of a native status-bar fill. Keep profile settings in the host and pass normalized RGB and opacity to the adapter.

- Pass restricted numeric values directly to native status bar setters. Read them through `reveal` before arithmetic or comparisons, including values in `OnValueChanged`.
- Use `renderUnitHealthText` for live health values and percentages on native font strings. Keep restricted health values in the native abbreviation and font-string APIs. The addon chooses where the primary and secondary text regions sit.
- Keep line visibility and legacy PlayerModel methods in the native frame wrappers where the generated interfaces omit them.
- Use the typed `luaString` adapter for Lua pattern iteration and native byte ranges.
- Define known CVars with typed codecs. Use explicit raw access for the client's dynamic console catalog. Keep the codecs platform independent and return native write failures as `Result`.
- The WoW CVar schema covers colorblind mode, the simulator filter and its numeric strength.
- Put extraction and declaration generation in the Rust CLI under `builder/`. Treat Blizzard documentation as data. Emit declarations under `build/types` or `.kumi/types` and keep Cargo output under `build/rust`. Leave extracted client files, generated output, binaries, and local paths out of commits.
- Limit concurrent host Node transpilers in the Rust CLI. Builds and checks use two workers by default. Accept `--jobs 1` for serial builds and reject values other than 1 or 2 before starting any transpilers. Keep worker startup and completion failures local to the selected target.
- Generate plugin activation files from explicitly configured feature declarations. Keep the entry and the TOC dependency summary under `build/entries` or `.kumi/entries`. The host owns packaging and plugin lifecycle.
- Discover `page.tsx` and `layout.tsx` under the application's `src/app/routes` and emit the route registry under `build/routes` or `.kumi/routes`. Keep the renderer and application routes outside the builder.
- Keep `KumiConfig` in `config.ts`. Bundle placement is build metadata that the host packager applies. Module imports describe public service dependencies and work in either placement.
- Process local image imports at build time. Preserve ready-made WoW TGA bytes and normalize other textures in the Rust builder. The host packages the per-bundle manifest. The Vite adapter caches PNGs for TGA sources.
- Expose file routing through `@kumi/router`. The Rust CLI generates a router and the `RoutePath` type from the same discovery pass. Keep route scope ownership and app-specific navigation in the host.
- Declare feature dependencies in `<feature>.module.ts` with `imports`, `providers`, and `exports`. Keep host input bindings and the container in the application.
- Create feature-owned stores in module providers and expose selected read-only refs and actions. Keep state persistence in a host-supplied `StoreStorage`. WoW SavedVariables writes target the named record after the host signals that its globals are loaded.
- Declare a generated stylesheet’s source in each importing bundle’s style inputs. Publish generated text by atomic rename from a temporary file in the same directory. Keep Windows sharing-error retries bounded and surface the original failure while output remains stale.
- Keep the TypeScript compiler frontend and Rust lowering backend separate. Reject unsupported TypeScript at its source position, and publish Lua only after typecheck and successful lowering.
- Pass opaque numeric color channels directly to the documented native FontString.SetTextColor and Texture.SetVertexColor setters. Reveal them before tint comparison or arithmetic.
- Preserve Lua calling conventions, multiple returns, nilable fields, and secret value boundaries. Generated frame methods use `this: object` so narrower typed wrappers can call them with Lua `self`. Global and namespace functions use `this: void`. Add declarations missing from the client export in `wow/native.ts` and leave generated types untouched.
- Name components in PascalCase and feature folders in kebab-case. Keep app integrations, settings pages, and app-specific packaging outside this repository.
- Keep intrinsic JSX tags and both JSX runtimes in the core. Put the animation entry point in `motion/`. Keep styled and compound controls in the consuming project's UI kit. `tsconfig.app.json` and `viteProjectAliases` map `@/` to the application's `src/`.
- Normalize browser-like intrinsic tags in the JSX factory. `span` maps to text, `input` dispatches by `type`, and `select` maps to a listbox with string options. Keep value and callback types on the native node contract.
- Use the automatic JSX runtime in new native starter examples. Keep named `createElement` and `Fragment` imports in fixtures that test the classic JSX path. Keep examples in the standalone typecheck and put the starter runtime and native mount in its entry point.
- Preserve JSX attribute evaluation, component and fragment order and text normalization when passing TSX to classic factories. Exercise the fixture on Lua 5.1 with the standalone and previous compilers.
- Compile module containers through the ordinary service runtime. Exercise import deduplication, cached resolution, cycle paths, failed scope cleanup and retry with both Lua 5.1 outputs.
- Recognize build decorators through symbols declared by the selected SDK. Type-check transformed source before Rust lowering. Exercise keyed list identity, ordered delivery, and disposal in Lua 5.1.
- Compile the WoW CVar schema through its typed factories. Verify false and zero defaults, rejected writes and native multiple returns with the Lua 5.1 mock.
- Keep native event payload arity, dispatch order and the listener snapshot. Exercise registration rollback, scope disposal and opaque payloads in Lua 5.1.
- Compile addon startup through the native dispatcher and scheduler. Exercise delayed and immediate activation, cancellation before login, and failure cleanup in Lua 5.1.
- Preserve live `Map` iterator order for native caches. Confirm fonts are updated in place and rounded textures retain fallback order and native margins.
- Capture a native dense multiple return in local arrays without extra arity work. Keep results that may contain nil on the explicit Lua tuple path. Verify frame reparenting preserves relative levels and respects combat lockdown.
- Compare the live native layout engine on the same mocked frames. Assert flow compaction, restored geometry and subscription cleanup when a child is hidden or disposed.
- Preserve optional slots when saving and restoring native anchors. Check invalid insets before writing and restore the caller's control if width-reserve installation fails.
- Preserve the explicit receiver of secure transaction methods. Verify duplicate ownership and defer secure cleanup through combat lockdown using the Lua 5.1 mock.
- Keep native geometry unchanged for reapplying identical CSS borders or updating only their color. Verify sliced and masked border paths, display rescaling, token repaint, and disposal through the Lua 5.1 mock.
- Lower `Function.call` with an explicit table receiver through the declared Lua calling convention. Preserve user methods named `call` and the evaluation order of the callable and its arguments.
- Compare secure click wrappers and override bindings at the native call boundary. Preserve explicit false priorities and restore frame references and attributes on disposal.
- Preserve Lua iterator state for native `pairs`. Verify special-window cleanup leaves unrelated and sparse registrations intact.
- Preserve native multiple returns at the return statement and through forwarding calls. Verify opaque class color channels and independent nil map coordinates on Lua 5.1.
- Expose typed JSX input bindings through `form.register(key)` in `@kumi/form`. Prefer a reactive state store through `values` for persisted forms. Validate the candidate before applying its patch and keep rejected edits local. Keep persistence in the host source. Preserve keyed and per-field adapters for existing consumers.
- Keep portable schemas in `@kumi/validate`. Forms accept synchronous `safeParse` schemas through `validator` and retain snapshot values on submit.
- Read form snapshots and error lists through `form.formState`. Read only the requested fields for keyed queries. Keep live view bindings on the field.
- Declare each writable form and store field with a concrete own default. See [Form and store values](../form-values.md) for patch and error behavior.
- Run both JSX targets through the shared transform. Resolve descendants of an imported `Form` inside its provider. Preserve explicit arrow and function children when the form controller is spread into the component. Use `renderForm` for imperative host composition. Attach native focus callback refs on mount and clear them on scope disposal.
- Use `v.rgb()` and `v.rgba()` for normalized color tuples and `toPercent` / `fromPercent` for whole-percent controls.
- Keep schema errors, field errors from host actions, and form-wide errors separate. Clearing a successful field write leaves other fields' errors intact.
- Keep translation optional in `@kumi/translate`. Configure the resolver at the application entry and call `useT()` in consumers. Put catalogs and locale selection in the host.
- Keep native form controls driven by their bound values. User interaction calls `onChange`. The caller writes to a ref or store, and the host updates the mounted control only. Dispose native handlers with the view scope.
- Use public string and numeric refs as text children. Let the mounted binding read those fragments and keep secret values on native setters. Check original TSX for eager ref reads before JSX transforms move them into callbacks. See [Reactive reads in JSX](../reactive-jsx.md).
- In Lua 5.1, copy a mutable classic for-loop initializer into a `const` inside the iteration before capturing it in a callback that can outlive that iteration. The Lua lint accepts callbacks whose synchronous use it can prove.
- Call Number and String directly in Lua-targeted TypeScript. Wrap those calls in an explicit lambda for callbacks. For boolean conversion, use a comparison suited to the value type such as `value === true` for a boolean setting. TypeScriptToLua 1.37.1 leaves global Boolean calls as Lua globals.
- Use explicit comparisons suited to the narrowed type when a Lua-targeted condition may receive a number or string. Use the shared builder truthiness check with the existing TypeScript program. Hosts can baseline existing findings by expression, use, and count.
- Write lists with `map` and stable JSX keys. The TSX build defers direct reactive map children. Run each row inside its own reactive scope, update compatible bindings in place, and dispose removed rows. Keep row identity derived from the item and use the index for layout. Compare committed row inputs without tracking the row render refs in the structural selector.
- Keep pure color operations, including sRGB contrast, in `utils/colors.ts`, which has no dependency on the runtime. Keep client calls and native value handling in `wow/`. Palette roles and game-specific presets belong to the consuming addon.

- Reconcile keyed JSX rows by stable keys in the core and mount them through the host. Update retained item and index refs. Validate keys before changing mounted rows. Child scopes release their host regions on removal or parent disposal.
- Keep pure color operations in `utils/colors.ts`, which has no dependency on the runtime. `ui/colors.ts` re-exports those utilities. Keep client calls and native value handling in `wow/`. Palette roles and game-specific presets belong to the consuming addon.
- Use `readClassColor` for comparable class RGB. Cache readable tuples by class file token and let the addon choose its fallback.
- Bind text color and font size on the text region. Validate plain hex colors before applying them. A native host may resolve font size to a font object to apply its own font and accessibility rules.
- Keep portable formatting and value helpers in `utils/`. They work without a host, DOM, or UI runtime. Put game-localized formatting and restricted value reads in the host adapter.
- Use `clampWoWNumber` for numeric input that may need Lua coercion or contain a secret value. Keep numeric-only clamping in `utils/number.ts`.
- Keep the `@kumi/utils` entry point as named exports. Put text, number, and formatting implementations in `utils/text.ts`, `utils/number.ts`, and `utils/format.ts`. Use platform-compatible string operations and document rounding and separators explicitly.
- Keep the [getting started guide](../getting-started.md), [router guide](../routing.md), [component examples](../components.md), and [API reference](../api.md) in sync with public exports and host contracts. Examples should use the API present on the same branch.
- Run the relevant typecheck and linters. A vendored checkout may resolve generated WoW declarations from its parent workspace's build or .kumi output. Verify generator changes against a complete Blizzard documentation export. Open a browser or the game only if the maintainer asks.
- Start work from `develop` and target it with development pull requests. Build a release on `release/<version>` from `develop`, merge it into `main`, then merge `main` back into `develop`.
- Update these notes when an implementation contract or workflow changes. Use the commit format in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Host, compiler, and runtime contracts

Current implementation: scoped WoW events, typed frame creation, and client-derived API types target Retail 12.1.5.70783. Frame wrappers include typed alpha, scale, and translation animations, font and texture regions, and numeric texture file IDs. The WoW adapter can look up a registered slash command by alias. The CLI compares signatures with `wow-api --diff`. Host applications supply the event transport and their build hooks.

`<image>` accepts PNG, JPEG, WebP, and TGA imports. The native descriptor includes dimensions and coordinates for padded textures. The Vite adapter supplies browser-readable URLs.

Image dimensions accept bindings. Preserve the intrinsic aspect ratio when one dimension is omitted. The WoW host can apply texture-specific styling through the native image hook.

An absolute native image with zero insets, no margins and CSS width and height of 100% uses both native corner points to follow its parent size.

Native WoW JSX supports frame, text, image, statusbar, button, editbox, checkbox, range, and listbox nodes with reactive bindings. `createForm` owns field state and accepts a synchronous validator. The core exposes `Result`, `pipe`, and explicit computed failures. Layouts receive `context` and `children`. The CLI discovers route groups and generates imports at build time.

Use `FC`, `PropsWithChildren`, and `UINode` for typed component composition. `<div>` and `Slot` describe layout and named widget positions. The WoW host supplies widget factories and receives frame handles through `mountNative`.

Use `@kumi/core/jsx-runtime` for automatic JSX. The shipped native compiler accepts the starter configuration and continues to accept classic JSX factories. Keep TypeScriptToLua in the compatibility checks. The `@kumi/motion` source package exposes transitions and timing.

Use `smoothStatusBarValue` for native animated updates of a `StatusBar`. Pass secret numbers directly to the bar. The adapter selects native interpolation when available.

Use `UnitToken` for known unit identifiers in WoW-facing APIs. It derives its names from the generated client enum and supports target suffixes. `api.UnitClass` validates literal tokens and also accepts dynamic strings returned by the client.

The WoW adapter includes typed legacy group, quest, loot, role check, and cinematic functions where client-generated declarations omit them. Use `isSecret` when a missing value has a different meaning from a restricted one. `reveal` accepts optional native values.

`rawField` reads string or numeric Lua keys without invoking a metatable. Use `setRawField` for writes
that must bypass the metatable, and pass `undefined` to clear a key.

Applications own their page composition and preview widgets. Build them from native primitives and keep their slots, state, and appearance in the application. Use `luaString.format` for WoW display strings that need Lua's numeric formatting. Use `formatWoWNumber` for client locale grouping of ordinary numbers. `readPlayerMapPosition` returns separate optional axes, and `formatMapCoordinates` formats normalized axes with client formatting.

Classic and automatic JSX support `box`, `text`, `button`, `h1` through `h6`, and `Fragment`. The renderer maps them to host regions. `style` accepts portable dimensions, opacity, and text size. Keep tag layout and heading defaults general. Preserve explicit JSX keys on element nodes for renderers that reconcile children.

Pass secret text directly to a FontString without using it in formatting, comparisons, or keys.

Use the typed anchor and texture-coordinate APIs to capture and restore native regions.

- Outside combat, absolute CSS can position an otherwise eligible child against its protected parent. The parent stays an anchor target and the child still passes the normal geometry checks. Images with opposing insets and auto sizing stretch to those insets.
- Use `anchorNativeRegion` for layouts that follow external WoW regions, measured offsets, or native animation. Use CSS or JSX for geometry owned by a view. Snapshot anchors with `captureNativeAnchors` before temporarily taking over a host frame and restore them with `restoreNativeAnchors`.

`kumi-pack compile` links the closed TypeScript module graph into Lua 5.1 using the TypeScript checker and the Rust backend. Unsupported runtime imports and unsupported syntax stop the standalone build with diagnostics. The current status-panel example links Result and the internal Signal factory. `Protect` is injected by each host, and WoW uses a `pcall` adapter.

Preserve native class receivers and the ordinary Lua access path for user getters and setters. Class methods require their receiver at the call site. Plain object properties and class accessors share the property ABI. Use declared class identity for instance checks, and keep text children lazy when joining nested text bindings.

Resolve constructor providers against compiled class identity. Preserve imported service values, dependency order, lifecycle calls, and circular dependency error paths.

Bind host globals through the SDK locations that declare the host ABI. Keep secret values behind the existing guards. Use raw tables for frame registries and preserve optional arguments through the `wow/frames.ts` host calls.

Preserve native hook installation guards and listener lifetime. A listener added during dispatch joins the next event, and a disposed owner stops receiving calls.

Evaluate destructured parameter defaults from left to right. Preserve the active scope default and the deferred latest-position write of the protected layout queue.

Initialize local function declarations at block entry so mutually recursive callbacks can call one another. Evaluate ordinary local initializers in their original order and make a captured self-reference resolve to its lexical local.

Bind native pattern operations through `wow/lua-string.ts`. Preserve Lua iterator calls and multiple results. In ordinary TypeScript tuple destructuring, evaluate the source once and apply defaults only to absent positions.

Preserve the order of receiver lookup and arguments in an optional call. A missing receiver or callback skips arguments, and an explicit native `this` still receives its original object. Named re-exports and namespace imports resolve to the same module instance as direct imports. Default style exports keep their own tables, and star exports follow the checker's binding selection.

Capture rest arguments as Lua varargs and keep populated slots at their original indices. Check own keys when a JSX child list can contain explicit nil slots.

Preserve the received argument count when forwarding a rest parameter through a closure. Emit unpacking only for a final spread argument whose representation has been checked.

Compile the production `createElement` factory in the Lua 5.1 regression. Exercise class overrides, keyed children in fragments, children after nil, lazy reactive text and native select options.

Resolve qualified classic JSX factories through their checker symbols, and require a free calling convention when invoking a factory by a qualified name.

Limit native object spread to materialized records from known object literals and compiled record factories. Copy own fields in spread order. Keep host and structural objects on the normal property access path.

Preserve array spread and expression evaluation order. Emit a Lua table constructor for a dense final spread and emit ordered appends when later entries follow a spread.

Lower standard numeric operations by their checker symbols. Keep TypeScript remainder, finite checks, NaN and signed zero semantics when crossing to Lua 5.1.

Represent `null` and `undefined` as Lua `nil` for WoW. Keep `false` as a value through nullish defaults, positional results and comparisons.

Use WoW's byte-string convention for compiled string operations. Keep CSS Grid scanning on the regular parser and verify valid tracks, invalid input and track limits in Lua 5.1.

Keep the existing layout solver as the reference for flex, grid and absolute child positions. Use dense internal sequences for owned work lists and keep sparse column scratch space indexed as a Lua array.

Keep CSS custom property lookup scoped to its element. Preserve its parent lookup, nested fallbacks, cycle handling and restricted-value guard.

Keep CSS token recipes on their existing resolve and merge paths. Copy changed record branches and numbered array slots while preserving unrelated values and the original style when nothing resolves differently.

Keep authored class order and inline overrides when composing CSS. Object rest copies only the remaining own fields. Class names, state variants and media variants retain their separate fields.

Keep state paint precedence by condition count, disabled state and author order, and reuse snapshot identity for unchanged paint.

Keep media queries attached to the element and scope that requested them. Resolve widths at inclusive boundaries, and use the same frame scheduler for binding updates and disposal.

Run `scripts/bench-native-project.mjs` with the built Rust package to compare the standalone Lua 5.1 compiler with the existing backend. It compiles `src/reactivity.ts` directly and links the real frame scheduler with a scoped watcher scenario. Check cycle recovery, conditional dependencies, cancellation, disposal, next-tick order, frame count and routine timers.

Keep the lazy field bindings in `state/store-bindings.ts` and the public export in `@kumi/state`. A keyed sync reads only the cached field. Run the settings fixture to compare cold mount, queued field updates and native text writes before changing this path.

Keep `@kumi/state` linked through named exports to the actual scope and store modules. Compile the public entry in the standalone regression and preserve missing-scope errors and computed cleanup through that entry.

Validate state patches before persistence and publish only after storage accepts the candidate. Keep false and zero in restored defaults. Snapshots expose an independent table, and observers stay attached to their original refs across writes and resets.

Create internal reactive dependency arrays, sets and observer maps through `src/owned-collections.ts`. Keep owned arrays dense and append present values only. Use `OwnedReadonlyArray` only at SDK boundaries that already require dense caller-provided arrays. Preserve Map and Set semantics and keep WeakMap keys weak.

Keep a reactive dependency's numeric ID on its own record, separate from the owned observer Set. Retain revision-based subscription cleanup. Native initial layout and image-layer updates must preserve the Trial runtime behavior; check synchronous geometry, texture reuse, and disposal with the native view fixture.

Use the SDK's `wow/lua-table.ts` boundary for weak WoW handle lookups. Keep the metatable on the owned registry table and use native frames only as keys.

Keep the native mount dispatcher within Lua 5.1's 60-upvalue limit. Text and image routines have their own captures. A layout root reads its containing frame during its queued pass. The guard checks every writable region and each in-flow anchor at dispatch.

The opt-in native Signal kernel replaces the internal factory module in the WoW bundle. Keep its TypeScript fallback and Rust emission in sync. The owner supplies tracking, notification, and dependency creation. The Lua backend keeps the public `ref().value` interface.

`createModuleContainer` resolves typed imports lazily and caches public exports by module ID. Service modules declare local providers with typed tokens and factories and export only registered tokens. Provider dependencies resolve inside the owning module. Keep raw host data outside the inter-module import graph. Missing inputs, dependency cycles, and protected factory failures return a `Result`. Setup and routes read services through `ModuleContext`. Providers can inject `moduleScope` with a host fork function. Register cleanup as resources are acquired. Failed attempts dispose their own scope and preserve resolved import scopes.

Frame wrappers expose typed `GetScript` for saving native handlers. Use `MinimapFrame` to type the native map with the client-generated zoom and mask methods. Adapters that restore subscriptions on Blizzard-owned frames can use `FrameEventRegistration` with `FrameMap`.

Use `reparentFrame` for reusable native views that need to preserve their layer order when they move between parents. Read native layer values before comparisons and respect client protection rules.
Button and status bar texture getters return `Texture | undefined`. Use `asTexture` to narrow a region returned by `GetRegions` after checking native access.

Frame and texture animation groups share typed Alpha, FlipBook, Rotation, Scale, and Translation animation methods. FlipBook exposes the native sheet rows, columns, and frame count.

GameTooltip wrappers expose native ownership and optional text colors while preserving the generated secret-value types.

The WoW adapter declares legacy macro-book calls and slot constants omitted by the client export. Use `macroBook` to read slots and apply out-of-combat writes as Results. Keep addon macro templates and slot-selection policies in the host project.

- Keep color token references live through native style bindings. Inherit JSX CSS variables by subtree and repaint only the mounted properties that use them. Keep palettes and profile policies in the host addon.

- Use <scrollview> for vertical scrolling. Set its viewport height and bind its content extent. The WoW host can supply a scrolling area with its own scrollbar and motion. Keep row pooling and application data in the consuming component.
- Size CSS scroll content against its native viewport. A custom scroll area can wrap that viewport in a wider frame.

- Intrinsic button drag handlers report vertical displacement in host layout pixels, positive down. Keep event conversion and cancellation in the renderer. Keep application ordering in the consuming component.

- Lower `@Module` in `builder/module-declarations.mjs`. Validate the static metadata before emission. `ModuleType` exists for TypeScript inference and the generated declaration must add no decorator evaluation to Lua. Use the same transform for WoW and Vite.

- Bind environment-specific values in the application entry point with `moduleInput`. Declare them in the provider's `inject` array. Keep direct module imports and public exports explicit.

- Declare module imports and providers as arrays. A class with no required constructor parameters can serve as its own provider and token. Declare the argument tokens for classes with required parameters. Inject only local tokens and explicit exports of imported modules. Keep legacy declarations compatible while consumers migrate.

The WoW adapter creates native aura containers with ordered flow groups, fixed slots, harmful-aura candidate filters, and native sorting. Hosts can register one group or initial slot at a time with the frame budget. A deferred container stays hidden until registration completes and applies the latest pending activation. A fixed slot can share the container's unit and lifecycle or run in a container with no flow groups. The host can perform the activation reread through its diagnostics. Style each aura button only in the initialization callback. Blizzard owns aura data and container dimensions. Keep appearance and unit selection in the application.

Aura groups and slots accept registered WoW template names. `cellWidth` and `cellHeight` default to `size` and define the native cell dimensions. `lineSpacing` and `rowGap` default to `gap` and map to the native line and vertical element spacing. Observe reused frames through `onReusedFrame` without restyling the protected aura button.

Native aura container groups choose sort methods through the Blizzard `AuraContainerSortMethod` table. `Default` falls back to `UnitFrameDebuff` when the client omits the default. `initialUnit` optionally seeds the hidden native display before registration and defaults to `"none"`.

Use `rebind(unit, filters)` after groups are registered to update filters while the display is hidden. Pass unique registered group keys with plain filter strings, and omit groups that should retain their settings. The client validates filter strings and candidate tables separately. Reuse immutable candidate tables for reference-based deduplication and omit a candidate table to clear it. Rejected updates retain the last accepted value and retry on a later rebind. `onGroupChanged` observes accepted changes. Clients without the string setter skip both filter updates. A rebind still cycles through `"none"` and the requested unit, enables and shows the frame, and queues one next-frame visibility refresh. Use `disable()` to hide the display and cancel its pending visibility refresh. Rebind returns a failure while the display is building or after retirement.

Bind native dispel textures with `bindAuraDispelTexture`. Keep restricted aura type and visibility in the client. Use `configureAuraMouse` so clicks pass through after tooltip configuration.

The WoW adapter creates native aura containers with ordered static groups and protected activation, disable, and retirement. Applications configure filters and style aura buttons only in the creation callback. Blizzard owns aura data and container dimensions. Keep appearance and unit selection in the application. Use `createAuraSlot` to mount one native-selected aura over a caller-owned frame. Style the button in `initializeFrame`, call `reread()` for active slots on polled units, and retire the slot with its frame. Use the slot frame and optional activation and reread callbacks for host diagnostics.

Use `bindAuraDurationText` and `bindAuraStackText` with native aura buttons. Configure warning colors and thresholds with plain settings. Let the client write live restricted durations and counts into its text regions.

Use `setAuraCountdownFormat` to configure native aura countdown text. The WoW adapter caches rule formatters by style and decimal places. The client formats live restricted durations.

The WoW adapter opens the native RGB color picker with optional live preview and debounced settings writes. The Blizzard cancel action restores the initial color. Applications own swatch styling and setting storage.

The WoW adapter includes native heal prediction for initialized health StatusBars. The controller exposes the four native StatusBars and the overflow edge Texture. Forward restricted amounts to native setters and pass the calculator overflow flag to native alpha. Keep prediction pattern assets and profile settings in the consuming addon.

Resolve the AddOns destination in the complete build path through `build.addonsDir` or `--addons-dir`. Pass `KUMI_ADDONS_DIR` to the host packager. Keep installation policy and packaging in the host.

Keep candidates under Unreleased until their checks pass and publication is approved. Follow the [release guide](../releasing.md).
