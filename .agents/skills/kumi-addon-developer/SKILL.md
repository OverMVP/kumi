---
name: kumi-addon-developer
description: Develop and independently review Kumi SDK and kumi-forever changes. Use for WoW addon features, bug fixes, UI and performance work, SDK adapters, and changes that span both repositories.
---

# Kumi addon development

Own implementation and verification. Send the code to a separate read-only reviewer using `kumi-review`. For a review-only request, follow `kumi-review` directly.

## Start a session

- On `kumi dev`, read the workspace `AGENTS.md` and the instructions in both Kumi repositories. Read the branch and working tree status of each checkout. Keep this workflow active for subsequent Kumi tasks in the session.
- Locate the Codebase Memory skill, the Kumi guides in the workspace and repository `.agents/skills/` catalogs, and the canonical `kumi-review` path. Load individual guides when their task comes up. If the host exposes an existing goal, check its state and follow the user's directions about resuming it.
- If the command includes a task, proceed with it. For a bare startup command, report the ready context and wait for a task. Startup itself is read-only.

## Locate the work

- Read the workspace and each affected repository's `AGENTS.md`. Identify the target client, the affected module, and the player-visible behavior or failure. In this workspace, `kumi` is the SDK and `kumi-forever` is the Forever addon.
- Inspect the SDK the addon actually resolves through `node_modules/@overmvp/kumi`. Confirm that it points to the intended checkout before changing both repositories. Use the installed Codebase Memory skill for structural exploration. Verify relevant graph results against the current source.
- For runtime bugs, trace the normal entry point through events, scheduling, reactivity, native frames, and cleanup. Read the actual saved report or stack when available. A recent event in a profiler is timing context. Use the measured job and its callers to establish what ran.

## Choose the ownership boundary

| Change | Home |
| --- | --- |
| Reusable WoW reads, hooks, protected writes, frame ownership, or lifecycle drivers | `kumi/wow/`, exposed through `@kumi/wow` when needed |
| TS-to-Lua, JSX runtime, scheduling, or reactive primitives | The owning Kumi SDK package or `kumi/builder/` |
| Forever-specific settings, presentation, or game policy | `kumi-forever/src/modules/<feature>/` |
| Controls, design tokens, and PNG art reusable within the addon | `kumi-forever/src/shared/` |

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
- In this workspace, use normal Git Flow branches from `develop` in the existing repository checkouts. Preserve existing edits.

## Check and hand off to the reviewer

1. Run the repository's checks for both sides of a cross-repository change. `npm run check` is the addon type, lint, and reactive JSX gate. The SDK's `npm run check` runs TypeScript. Respect the user's check-only instructions. If delivering a build, compile for the actual client because typecheck alone cannot validate Lua lowering. Open the game or a browser only on explicit request.
2. Have a separate reviewer inspect the final code diff and any earlier stages required by the user or project. Use `kumi-forever/.agents/skills/kumi-review/SKILL.md` in the shared workspace. The SDK checkout also carries `.agents/skills/kumi-review/SKILL.md` for standalone work. Use GPT-6.2 Astra at `xhigh` in Codex and an Opus 5.5 subagent at `xhigh` in Claude Code. Use the host session's own delegation tools.
3. Give the reviewer the task and reproduction, target client, repositories and diff bases, affected paths, checks already run, and live behavior still unverified. For changes that span both repositories, send both diffs as one review. Keep the reviewer read-only and have them cite source and a concrete failure case for each finding, with the trigger that real use produces. Findings that only a generated input reaches, in the manner of a property-based test, are dropped.
4. Check each finding for a false positive before fixing it: read the guards in the callers, find the trigger, and reproduce it when a test or build can. Reject a finding that a guard already covers or that needs input real use never produces, and tell the reviewer why. Address confirmed findings, rerun affected checks, and return meaningful corrections to the reviewer. Report any unavailable gate or reviewer accurately. If the task calls for local commits or merges, land the reviewed changes in SDK-to-addon dependency order. A local merge and a remote push are separate operations.

Report what changed, where it lives, what passed, and what still needs evidence. Keep client observations and source-based conclusions distinct.
