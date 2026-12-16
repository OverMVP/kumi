# Project structure

A Kumi project is split into three parts: the **app**, the **features** and the **shared** code.

```text
MyAddon/
├── kumi.config.ts          The addon: name, title, SavedVariables, plugins
├── src/
│   ├── app/                Starts the addon and holds app-wide parts
│   │   ├── main.ts         startAddon(AppModule, { theme })
│   │   ├── app.module.ts   The root module: features, window, app stores
│   │   ├── theme.ts        Textures, fonts and control skins
│   │   ├── layout/         The window's frame
│   │   └── routes/         Window pages, one folder per page
│   ├── modules/            One folder per feature
│   │   └── greeting/
│   │       ├── greeting.module.ts   The feature's public API
│   │       ├── api/        Thin wrappers around WoW calls
│   │       ├── services/   Logic, as @Injectable classes
│   │       ├── model/      Stores: the feature's state
│   │       ├── ui/         Components
│   │       └── widgets/    Bigger screens made of components
│   └── shared/             Reusable code with no feature logic
│       ├── ui/             Buttons, toggles, sliders
│       ├── styles/         Design tokens
│       ├── lib/            Pure helpers, such as formatting
│       ├── api/            Shared WoW wrappers, such as textures and fonts
│       └── assets/         Images imported by components
├── Assets/                 Files copied into the addon folder as they are
├── AGENTS.md, CLAUDE.md    Instructions for AI coding agents
└── .claude/skills/, .agents/skills/
```

## The layers of a feature

Code inside a feature depends in one direction only:

```text
ui/, widgets/  →  model/  →  services/  →  api/  →  @kumi/wow
```

| Layer | Holds | May use |
| --- | --- | --- |
| `api/` | One small function per WoW call. Takes and returns plain values. | `@kumi/wow` |
| `services/` | The feature's logic: rules, calculations, decisions. | `api/` |
| `model/` | Stores: state, saving, reacting to events. Store actions call services. | `services/` (with `inject`) |
| `ui/` | Components that show data and report clicks. | `model/`, `shared/` |
| `widgets/` | Screens built from the feature's components, such as a HUD panel or a page. | `ui/`, `model/`, `shared/` |

A module can register a component from `ui/` directly in `views`, as in the [target HUD](../README.md#target-health-hud). Add `widgets/` when several feature components come together to form a panel or page.

A component never calls WoW or a service directly: it calls a store action, the store calls a service, and the service calls `api/`. This keeps every piece easy to read and easy to test.

`npm run check` enforces these rules with ESLint. See [Rules](rules.md).

## Features talk through their module file

Each feature has a `<name>.module.ts` file. It is the feature's public API, like an `index.ts` barrel, but it also tells Kumi what the feature provides:

```ts
export { useGreetingStore } from "./model/greeting.store";

const metadata = {
    id: "greeting",
    providers: [GreetingService],
    stores: [useGreetingStore],
    views: [GreetingHud],
    exports: { greeting: GreetingService },
} as const;

@Module(metadata)
export class GreetingModule extends ModuleType<typeof metadata> {}
```

Another feature imports `GreetingModule` in its own module and imports `useGreetingStore` from `greeting.module.ts`, never from `greeting/model/...` directly.

## Where do shared stores go?

A store belongs to the feature that owns its data. When several features need the same data, give that data its own feature and let the others import it.

For example, a `session` feature owns the current dungeon run. A `timer` feature and a `loot` feature both read it:

```text
src/modules/session/        owns useSessionStore
src/modules/timer/          timer.module.ts: imports: [SessionModule]
src/modules/loot/           loot.module.ts:  imports: [SessionModule]
```

Every `useSessionStore()` call returns the same store for the whole addon, also inside plugins and parts loaded on demand. Do not put stores in `shared/`: shared code is for things that know nothing about your addon's data.

App-wide stores that belong to no feature, such as slash commands, live in `src/app` and are listed in the app module's `stores`.

## The app

`src/app` starts the addon. `main.ts` calls `startAddon` with the root module. `app.module.ts` imports the features, declares the window and lists app stores. Pages in `src/app/routes` are thin: each one renders a widget from a feature.
