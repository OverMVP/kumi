---
name: kumi-sdk-starter
description: Verify the Kumi starter template and CLI end to end - create a fresh project from the checkout, check, build for Forever or Retail, and link it into the game. Use after changing templates/addon, the CLI, the build or any public API the starter uses.
---

# Check the starter

```powershell
node scripts/kumi-cli.mjs init ../KumiStand
cd ../KumiStand
npm pkg set devDependencies.@overmvp/kumi=file:../kumi
npm install
npm run check
npm run build -- --target forever
```

- `check` must pass with no ESLint findings: the starter is the reference app.
- The build writes `build/addons/KumiStand` and one folder per plugin. Look at the TOCs: `## Dependencies`, `## Group`, `## X-Kumi-Plugin`.
- To try it in the game, run `npm run link -- "<game>/_forever_/Interface/AddOns"` once, then `/reload` after each build.

When the starter changes:

- Keep allocation diagnostics in the SDK preset. Keep automatic event and reactive callback checks in `templates/addon/config/eslint/performance/`. Verify both through the generated project's ESLint configuration, including harmless forwarding and a fake SDK function.

- Keep it on public APIs, following `api → services → model → ui/widgets`.
- Update `templates/addon/README.md`, `AGENTS.md` and the project skills in `.agents/skills`. That is the only skills folder; `kumi init` links `.claude/skills` to it for Claude Code, and the link stays out of git.
- Placeholders filled by `kumi init`: `__ADDON_NAME__`, `__ADDON_DB__`, `__ADDON_SLASH__`, `__PROJECT_NAME__`, `__KUMI_PACKAGE__`, `__KUMI_VERSION__`.
