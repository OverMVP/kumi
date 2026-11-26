# Working on Kumi

- Read the relevant [implementation notes](docs/agents/implementation.md) before changing an SDK or compiler contract. Use the [TSTL compatibility notes](docs/agents/tstl-compatibility.md) for comparison fixtures.
- Keep portable JSX, reactivity, and layout in `src/`. Keep WoW native calls, receiver types, secret values, and protected writes in `wow/`. The TypeScript checker frontend and Rust backend live in `builder/`.
- Use the default npm demo to check changes across generated projects. Keep user-facing examples on the shipped native compiler path, with automatic JSX and stylesheet layout where applicable.
- Run the relevant typecheck and lint checks. Verify generated WoW declarations against a complete client export. Open the browser or game only when asked by the maintainer.
- Use the installed codebase-memory skill for structural exploration. Check graph coverage and read the actual source for incomplete or stale results.
- Follow the [contribution guide](CONTRIBUTING.md) and normal Git Flow. Keep generated output, credentials, client files, installed dependencies, and workspace paths out of commits.
- Follow the [setup store contract](docs/agents/setup-store.md) when wiring a store through a decorated module provider.
- Follow the [component contract](docs/agents/components.md). Declare PascalCase JSX components with one typed reactive props object and a forwarded ref. Keep native frame work inside WoW adapters.
- Keep the npm starter aligned with KumiUI. Use decorator-based modules and services, keep feature code in explicit `model/`, `api/`, `services/`, and `ui/` slices, and put reusable controls in `shared/ui`. The [starter instructions](templates/addon/AGENTS.md) apply to the generated project.
