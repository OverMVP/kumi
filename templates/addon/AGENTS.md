# Working on this Kumi addon

- Start the addon in `src/app/main.ts` with `startAddon(AppModule)`. Declare modules with `@Module` and `ModuleType`. Declare services with `@Injectable` and use constructor injection. Use `@Inject(token)` for dependencies supplied by a token.
- Put each feature under `src/modules/<feature>`. Keep data types, defaults and pure transformations in `model/`, WoW API and persistence adapters in `api/`, coordination and scoped lifecycle in `services/`, and views and routes in `ui/`.
- Declare PascalCase components and render them through JSX. Give every component one typed props object, forward its optional ref to its public node or control, and pass reactive fields as bindings.
- Put reusable controls in `src/shared/ui`. Feature pages import shared controls. Shared controls accept their data and callbacks as props. Keep feature SCSS beside the feature views and shared design tokens under `src/shared/styles`.
- Import compiled `.module.scss` from `@kumi/styles/<path>`, omitting the extension. Keep direct WoW calls, frame and region methods, and combat protection in `api/` slices. Build those adapters on `@kumi/wow`. Use high-level SDK helpers from services. Keep host table access in `api/`. Use readable SDK operations for protected results. Use the store's field refs to drive UI and HUD rendering. Use the module scope for subscriptions and disposal.
- Run `npm run check` and `npm run build` for changes. The WoW folder can link to the build output. See the [README](README.md) for the architecture and build commands.
