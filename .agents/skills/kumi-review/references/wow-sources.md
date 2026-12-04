# WoW sources

Check game behavior here before stating it. Use local sources first. Use public references when local sources do not settle the question. Name the source and the client build in the finding.

## Find the target client

- The build target is in the build script, for example `kumi build --target forever`.
- `KUMI_WOW_DOCS` points at Blizzard's API documentation export, and its folder name usually carries the version, for example `retail-api-12.1.5.70783`.
- The project's README or contributor guide may name the export its workspace uses.

Behavior changes between clients and patches. Secret values and addon restrictions changed a lot in the 12.x clients. Do not rely on memory for them.

## Local sources, in order

1. **Generated declarations:** `build/types/wow-api.d.ts`, written by `npm run check`.
   - They give exact parameters, results and optional functions.
   - They mark functions "Can return secret values" and "Restricted by the WoW client".
   - Search the file for the function or widget method.
2. **Blizzard's API documentation export** in `KUMI_WOW_DOCS`.
   - The declarations are generated from it.
   - It gives event payloads, argument restrictions and secret flags per field.
3. **Kumi SDK source and docs.**
   - `wow/` shows how the SDK wraps a call. `docs/wow-api.md` and `docs/advanced.md` describe the contracts.
   - In an addon, the SDK is `node_modules/@overmvp/kumi`.
4. **Generated event catalogs and shared adapters in the project**, for example a shared `api/` folder that lists frame events.

## Public references

Use these when the local sources do not cover Blizzard's own Lua (FrameXML), a widget's behavior, or the history of a change.

| Source | Use it for |
| --- | --- |
| Blizzard UI source mirror: https://github.com/Gethe/wow-ui-source | Blizzard globals and frame scripts: `FloatingChatFrame.lua`, `ChatFrame.lua`, action bars, nameplates. Pick the branch that matches the target client. |
| FrameXML browser: https://www.townlong-yak.com/framexml/ | The same code by build, with diffs between builds. |
| Warcraft Wiki: https://warcraft.wiki.gg/ | API, widget and event pages, secure execution and taint, protected functions, and the API change notes for each patch. Search the site for the exact function or event name. |

**Rules for external lookups:**
- Query only public names: the function, event, global or widget method. Never include project code, paths or names.
- Prefer the source that matches the target build. When sources disagree, the client's own generated documentation and that build's FrameXML win over a wiki page.
- Quote the line or field that settles the question, with its URL.
- When no source settles it, report a question, not a finding.

## Facts to verify for each call a finding depends on

| Question | Where it is answered |
| --- | --- |
| Can it return a secret value? Which result? | Declarations ("Can return secret values"), the API export |
| Is it restricted or protected? Which frames? | Declarations ("Restricted by the WoW client"), Warcraft Wiki pages on protected functions and taint |
| What happens in combat? | Wiki secure execution pages, FrameXML of the caller |
| Does it exist on the target client, and under which namespace? | Declarations, the API export |
| What does a Blizzard global do, and does it expect a hardware event or secure execution? | FrameXML source for the build |
| Which events does it raise, and with which payload? | API export, wiki event page |
