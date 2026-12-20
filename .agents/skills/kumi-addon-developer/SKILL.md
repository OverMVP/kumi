---
name: kumi-addon-developer
description: Develop Kumi SDK features and addons. Use for WoW addon features, bug fixes, UI and performance work, SDK adapters, and changes that span both repositories.
---

# Kumi addon development

Own implementation and verification. Review the final diff with `kumi-review`. For a review-only request, follow `kumi-review` directly.

## Start a session

- On `kumi dev`, read the workspace `AGENTS.md` and the instructions in each affected project. Read the branch and working tree status of each available checkout. Keep this workflow active for subsequent Kumi tasks in the session.
- Read the relevant guides in the project's `.agents/skills/` directory. Load additional guides when their task comes up.
- If the command includes a task, proceed with it. For a bare startup command, report the ready context and wait for a task. Startup itself is read-only.

## Locate the work

- Read the workspace and each affected repository's `AGENTS.md`. Identify the target client, the affected module, and the player-visible behavior or failure.
- Inspect the SDK the addon actually resolves through `node_modules/@overmvp/kumi`. Confirm that it points to the intended checkout before changing both repositories. If a code graph is available, check its results against current source.
- For runtime bugs, trace the normal entry point through events, scheduling, reactivity, native frames, and cleanup. Read the actual saved report or stack when available. A recent event in a profiler is timing context. Use the measured job and its callers to establish what ran.

## Choose the ownership boundary

| Change | Home |
| --- | --- |
| Reusable WoW reads, hooks, protected writes, frame ownership, or lifecycle drivers | `kumi/wow/`, exposed through `@kumi/wow` when needed |
| TS-to-Lua, JSX runtime, scheduling, or reactive primitives | The owning Kumi SDK package or `kumi/builder/` |
| Addon-specific settings, presentation, or game policy | `<addon>/src/modules/<feature>/` |
| Controls, design tokens, and PNG art reusable within the addon | `<addon>/src/shared/` |

Keep addon native calls in `api/`, orchestration in `services/`, reactive or saved state in `model/`, and rendering in `ui/`. Import other features through their module entry points. Give general-purpose native lifecycles a reusable SDK contract and keep addon behavior in configuration and callbacks.

Open targeted guides from the workspace or repository `.agents/skills/` when relevant.

| Work | Guides |
| --- | --- |
| Addon features and plugins | `kumi-feature`, `kumi-plugin` |
| UI, store, native API calls, and build debugging | `kumi-ui`, `kumi-store`, `kumi-wow-api`, `kumi-build-debug` |
| SDK adapters, compiler, and checks | `kumi-sdk-wow-adapter`, `kumi-sdk-compiler`, `kumi-sdk-test`, `kumi-sdk-starter` |
| Publishing an SDK release | `kumi-sdk-release` |
| Independent review | `kumi-review` |

## Implement for the target client

- Read `kumi/docs/runtime-performance.md` before changing frequent updates. Reuse scoped frame jobs, bag snapshots and existing native hooks. Separate skin paint from placement. For a manually partitioned archive, give its storage a dedicated key.
- Use `/** @hot */` for allocation warnings and `/** @noalloc */` for checked leaf functions. Verify the generated Lua when relying on vararg forwarding. Run `npm run test:performance` from the SDK when changing those contracts.

Build UI with JSX and CSS first. Use the `kumi-ui` skill to put normal flow and visual dimensions in adjacent CSS modules and identify placements that require a native anchor.

- Read the existing SDK helper and generated WoW declarations before using a native API. Verify client-specific behavior against its Blizzard FrameXML. Handle unreadable and secret values at the boundary, and distinguish frame access from permission to write in combat.
- Scope jobs, hooks, bindings, and leases to the feature that owns them. Preserve Blizzard input when skinning a control. Restore borrowed geometry and paint on release, including a partial application or combat-deferred restore.
- Use the existing scheduler and keep event-driven updates bounded. For reused native frames, verify current ownership before a deferred write. Preserve existing SavedVariables and profile behavior across reloads.
- Follow `kumi/docs/rules.md` and the conventions of adjacent code. Keep runtime code within Kumi's Lua 5.1 compiler subset. Use shared JSX controls and theme tokens for addon UI. Put approved design artifacts in the addon's `design/` and reusable PNGs in `src/shared/assets/`.
- Follow the project's contribution guide and preserve existing edits.

## Check and review

1. Run the repository's checks for both sides of a cross-repository change. `npm run check` is the addon type, lint, and reactive JSX gate. The SDK's `npm run check` runs TypeScript. Respect the user's check-only instructions. If delivering a build, compile for the actual client because typecheck alone cannot validate Lua lowering. Open the game or a browser only on explicit request.
2. Review the final diff with the project's `kumi-review` guide. For changes spanning the SDK and an addon, check both sides together.
3. Verify each finding against real callers, client behavior and existing guards. Fix confirmed defects and repeat the affected checks.

Report what changed, where it lives, what passed, and what still needs evidence. Keep client observations and source-based conclusions distinct.
