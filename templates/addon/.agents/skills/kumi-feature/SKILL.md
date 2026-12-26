---
name: kumi-feature
description: Add a new feature module to a Kumi addon with its api, services, model, ui and widgets layers, and wire it into the app module. Use when the user asks for a new feature, panel, tracker or system in a Kumi project.
---

# Add a feature

For repeated events and reactive work, read the [performance rules](../../../config/eslint/README.md). Decide who owns each job, snapshot and subscription. Check that release cancels pending work and a remount gets fresh state. Exercise an unchanged update and a changed update.

1. Pick a short lowercase name, for example `loot`. Create `src/modules/loot/` with the folders you need: `api/`, `services/`, `model/`, `ui/`, `widgets/`.
2. **api/**: adapt native data or client operations when needed. Skip this layer for ready-to-use SDK functions.

   ```ts
   // src/modules/loot/api/money.api.ts
   import { api } from "@kumi/wow";
   export function readMoney(): number { return api.GetMoney(); }
   ```

3. **services/**: the logic, as an `@Injectable` class that owns policy and calls an adapter or public SDK helper. Return typed errors for presentation hooks to translate.

   ```ts
   @Injectable()
   export class LootService {
       money() { return readMoney(); }
       gained(start: number, now: number) { return Math.max(0, now - start); }
   }
   ```

4. **model/**: a store that injects the service. See the kumi-store skill.
5. **ui/** and **widgets/**: components that read the store. See the kumi-ui skill.
6. **loot.module.ts**: the manifest and public API.

   ```ts
   export { useLootStore } from "./model/loot.store";

   const metadata = {
       id: "loot",
       imports: [],                 // other features this one reads, by their module class
       providers: [LootService],
       stores: [useLootStore],
       views: [],                   // HUD widgets to show while the feature runs
       exports: {},
   } as const;

   @Module(metadata)
   export class LootModule extends ModuleType<typeof metadata> {}
   ```

7. Add `LootModule` to `imports` in `src/app/app.module.ts`. If the feature should be optional, make it a plugin instead (kumi-plugin skill) and do not import it.
8. Run `npm run check` and `npm run build -- --target forever`.

Rules: other features import only `loot.module.ts`. Components never import `api/` or `services/`.
