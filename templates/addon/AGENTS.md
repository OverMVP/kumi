# Working on this Kumi addon

- Start the addon in `src/app/main.ts` with `startAddon(AppModule)`. Declare modules with `@Module` and `ModuleType`. Declare services with `@Injectable` and use constructor injection. Use `@Inject(token)` for dependencies supplied by a token.
- Put each feature under `src/modules/<feature>`. Keep data types, defaults and pure transformations in `model/`, WoW API and persistence adapters in `api/`, coordination and scoped lifecycle in `services/`, and views and routes in `ui/`.
- Render components through JSX and give each component one props object. Forward reactive fields as bindings so a changing field can update its native property without remounting the component.
- Put reusable controls in `src/shared/ui`. Feature pages import shared controls. Shared controls accept their data and callbacks as props. Keep feature SCSS beside the feature views and shared design tokens under `src/shared/styles`.
- Import compiled `.module.scss` from `@kumi/styles/<path>`, omitting the extension. Keep direct WoW calls, frame and region methods, and combat protection in `api/` slices. Build those adapters on `@kumi/wow`. Use high-level SDK helpers from services. Keep host table access and secret guards in `api/`. Use the store's field refs to drive UI and HUD rendering. Use the module scope for subscriptions and disposal.
- Run `npm run check` and `npm run build` for changes. The WoW folder can link to the build output. See the [README](README.md) for the architecture and build commands.
