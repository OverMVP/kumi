# One addon in nine chapters

Build a small party and raid monitor on top of the starter. Its settings window remains usable throughout. The HUD is read-only. Blizzard retains targeting, click casting, combat input and its original frames.

## Get a complete project

From the SDK checkout, follow the [toolchain setup](getting-started.md). Choose a chapter number from 1 to 9. The command creates a new project in a temporary directory, installs a local SDK archive, applies every chapter through that number and prints the project location. Keep the parent directory with the archive if you move the project.

```sh
npm run course -- 4
```

For continuous work, start at chapter 1 and apply the following edits to that same project. Run `npm run check` and `npm run build -- --target forever` inside it after each step. Substitute `retail` for the Retail client. To verify every intermediate state from one clean starter, run `npm run course -- all` from the SDK checkout. The command runs Lua interactions when Python with Lupa is installed. It never writes to the game directory.

## 1. A checkbox with an image

Open Home. The starter can send a wave, but it has no way to mark the group as ready. Copy **CheckButton.module.css** and **CheckButton.tsx** from the [headless checkbox example](components.md) into `src/shared/ui`. Use the starter's Dot texture as the indicator. The entire row is clickable. The view owns the draft flag.

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
-import { storeToRefs } from "@kumi/state";
+import { ref, storeToRefs } from "@kumi/state";
+import { CheckButton } from "../../../shared/ui/CheckButton";
```

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
+    const ready = ref(false);
     return (
         <div className={styles.overview}>
+            <CheckButton label="Group ready" checked={ready} onChange={(value) => (ready.value = value)} />
```

Click the label twice. The dot should appear and disappear. For a setting that must survive reload, move the ref to a [persisted store](stores.md#save-state-between-sessions).

## 2. A settings grid

The starter settings use the existing greeting store. Replace the two **GreetingSettings** files with the [responsive grid](styling.md#grid-layout), including the form component under [Connect the page](styling.md#connect-the-page-to-the-form). Leave the Home checkbox in place.

At 400 px of page width or less, each label moves above its control. Resize the window and change the opacity. Verify that the draft survives the layout change, then reset it. Extend the grid by adding a label and its control as adjacent children.

## 3. A target frame

Follow [Target health HUD](../README.md#target-health-hud) through all three edits. The module now owns a bar and percentage text backed by one unit. Switch targets with different maximum health, then clear the target. Both readings should change together and the frame should disappear. Add [power or portrait bindings](wow-api.md#unit-presentation-adapters) to that same unit for a more detailed display.

## 4. A target nameplate

The fixed HUD tells you how much health the target has. Add a second reading above its world plate. In Kumi Forever the nameplate store keeps the carrier, occupant and visual separate. This chapter uses the same ownership rule for a single target. It leaves the stock plate intact.

**`src/modules/target/ui/Plate.module.css`**

```css
.plate {
    -kumi-anchor: top 0 -12px;
    width: 104px;
    height: 6px;
    background-color: var(--color-panel);
}

.health {
    position: absolute;
    inset: 0;
    color: #43d5bb;
}
```

**`src/modules/target/ui/usePlate.tsx`**

```tsx
import { ref } from "@kumi/state";
import { nameplateEventUnit, nameplateHost, useAttachedView, useEvent } from "@kumi/wow";
import { UnitHealth, type UnitModel } from "kumi/ui";
import styles from "./Plate.module.css";

export function usePlate(target: UnitModel) {
    const visible = ref(false);
    let owner: string | undefined;
    const attach = useAttachedView(() => (
        <div className={styles.plate} shown={visible}>
            <UnitHealth unit={target} className={styles.health} smooth />
        </div>
    ));

    function sync() {
        const host = nameplateHost("target");
        owner = host.ok && attach(host.value.base).ok ? host.value.unit : undefined;
        visible.value = owner !== undefined;
    }

    useEvent("PLAYER_TARGET_CHANGED", sync);
    useEvent("NAME_PLATE_UNIT_ADDED", sync);
    useEvent("NAME_PLATE_UNIT_REMOVED", (token) => {
        if (owner !== undefined && owner === nameplateEventUnit(token)) {
            owner = undefined;
            visible.value = false;
        }
    });
    sync();
}
```

**`src/modules/target/ui/TargetHud.tsx`**

```diff
+import { usePlate } from "./usePlate";
 import styles from "./TargetHud.module.css";
```

**`src/modules/target/ui/TargetHud.tsx`**

```diff
     const target = useUnit("target");
+    usePlate(target);
```

Move the target outside nameplate range. The fixed HUD remains while the extra bar disappears. Selecting a different target must never leave the old plate displaying the new unit. For a full replacement, use the [pooled driver](advanced.md#pooled-nameplate-driver) and confirm ownership before hiding stock artwork.

## 5. A native status bar

Change only the nameplate. Keep its ownership and visibility logic. This is the lower-level option when the design needs direct access to the native range or orientation.

**`src/modules/target/ui/usePlate.tsx`**

```diff
-import { UnitHealth, type UnitModel } from "kumi/ui";
+import type { UnitModel } from "kumi/ui";
```

**`src/modules/target/ui/usePlate.tsx`**

```diff
-            <UnitHealth unit={target} className={styles.health} smooth />
+            <statusbar
+                className={styles.health}
+                min={0}
+                max={target.maxHealth}
+                value={target.health}
+                resetKey={target.resetKey}
+                smooth
+            />
```

The visible result should match chapter 4. Passing the reset key prevents interpolation across owners. Keep the client readings in bindings. Arithmetic on restricted health values can fail in combat.

## 6. Party frames

Until now the only stable token was `target`. A party has a player and four companion slots. Give each slot its own unit and keep the label on top of the bar. The read-only monitor sits above the default player controls.

**`src/modules/target/ui/Group.module.css`**

```css
.group {
    -kumi-anchor: left 24px 0;
    display: grid;
    grid-template-columns: 112px;
    grid-auto-rows: 24px;
    gap: 4px;
    width: 112px;
    height: 136px;
}

.member {
    width: 112px;
    height: 24px;
    background-color: var(--color-panel);
}

.health {
    position: absolute;
    inset: 0;
    color: #226e64;
}

.name {
    position: absolute;
    inset: 0 6px;
    color: var(--color-text);
}
```

**`src/modules/target/ui/Group.tsx`**

```tsx
import { UnitHealth, UnitName, useUnit } from "kumi/ui";
import styles from "./Group.module.css";

const party = ["player", "party1", "party2", "party3", "party4"];

function Member({ token }: { readonly token: string }) {
    const unit = useUnit(token);
    return (
        <div className={styles.member} shown={unit.visible}>
            <UnitHealth unit={unit} className={styles.health} smooth />
            <UnitName unit={unit} className={styles.name} />
        </div>
    );
}

export function Group() {
    return (
        <div className={styles.group}>
            {party.map((token) => (
                <Member key={token} token={token} />
            ))}
        </div>
    );
}
```

**`src/modules/target/target.module.ts`**

```diff
+import { Group } from "./ui/Group";
 import { TargetHud } from "./ui/TargetHud";
```

**`src/modules/target/target.module.ts`**

```diff
-    views: [{ component: TargetHud, combatUpdates: true }],
+    views: [
+        { component: TargetHud, combatUpdates: true },
+        { component: Group, combatUpdates: true },
+    ],
```

Join a group after login and replace one player. A slot key identifies the row. The reset key identifies a change of occupant. The latter must change even if the group size stays the same. Add a role icon or a dispel indicator to the same member component. For secure group clicks consult [protected layout](advanced.md#protected-layout).

## 7. A raid grid

The five fixed cells are enough for a party. In a raid, display one row per roster slot, in token order. Four columns leave room for ten rows. A separate service owns the list so a health change never rebuilds it.

**`src/modules/target/api/roster.ts`**

```ts
import { api } from "@kumi/wow";

export function raidSize() {
    return api.IsInRaid() ? api.GetNumGroupMembers() : 0;
}
```

**`src/modules/target/services/roster.ts`**

```ts
import { raidSize } from "../api/roster";

const party = ["player", "party1", "party2", "party3", "party4"];

export function readSlots(previous?: string[]) {
    const size = raidSize();
    if (size === 0) return party;
    if (previous !== party && previous?.length === size) return previous;
    const rows: string[] = [];
    for (let index = 1; index <= size; index++) rows.push("raid" + index);
    return rows;
}
```

**`src/modules/target/model/roster.ts`**

```ts
import { ref } from "@kumi/state";
import { useEvent } from "@kumi/wow";
import { readSlots } from "../services/roster";

export function useRoster() {
    const tokens = ref(readSlots());
    function refresh() {
        tokens.value = readSlots(tokens.value);
    }
    useEvent("GROUP_ROSTER_UPDATE", refresh);
    return tokens;
}
```

**`src/modules/target/ui/Group.tsx`**

```diff
+import { useRoster } from "../model/roster";
 import styles from "./Group.module.css";
-
-const party = ["player", "party1", "party2", "party3", "party4"];
```

**`src/modules/target/ui/Group.tsx`**

```diff
 export function Group() {
+    const tokens = useRoster();
     return (
         <div className={styles.group}>
-            {party.map((token) => (
+            {tokens.value.map((token) => (
```

**`src/modules/target/ui/Group.module.css`**

```diff
-    grid-template-columns: 112px;
+    grid-template-columns: repeat(4, 112px);
     grid-auto-rows: 24px;
     gap: 4px;
-    width: 112px;
-    height: 136px;
+    width: 460px;
+    height: 276px;
```

Convert the party to a raid. The first raid token replaces the separate player row. Leave the raid and check that the party tokens return. This layout follows the roster index. For subgroup columns, supply a roster model with subgroup and slot metadata. Keep each label attached to its own token.

## 8. Bound the work

Several roster notifications can arrive in the same frame. Queue a single size read per pending burst. The individual health bindings still respond directly to their own unit events.

**`src/modules/target/model/roster.ts`**

```diff
+import { useFrameJob } from "@kumi/core";
 import { ref } from "@kumi/state";
```

**`src/modules/target/model/roster.ts`**

```diff
-    useEvent("GROUP_ROSTER_UPDATE", refresh);
+    const update = useFrameJob(refresh, { label: "Update raid membership" });
+    useEvent("GROUP_ROSTER_UPDATE", update.schedule);
```

Compare membership reads before and after the edit. The Lua walkthrough fires a burst, replaces the occupant of an existing slot, then returns to a party. Check the [scheduling guide](runtime-performance.md#sharing-the-frame-budget) before adding expensive per-member work. Use a dev trace for client timings.

## 9. A plugin extension

The starter already ships Playtime in its own addon. Use that plugin to identify the session timer in the footer. The host provides the extension slot and owns the window. Only the plugin needs to import the playtime store.

**`src/modules/playtime/ui/PlaytimeBadge.tsx`**

```diff
-    return <span className={styles.badge} value={computed(() => formatDuration(playtime.session))} />;
+    const caption = computed(() => "Session " + formatDuration(playtime.session));
+    return <span className={styles.badge} value={caption} />;
```

Check the footer, disable Playtime and reload. The timer disappears and group monitoring remains available. [Plugin registration](plugins.md) explains the entry and extension contract. A second plugin could publish raid attendance through its own page without extending the group renderer.

## Verification limits

The walkthrough runs generated Lua against a mock. Confirm real party changes, nameplate range, scale and combat restrictions in the client. A native plate that cannot be inspected must keep its stock display. The course never mutes a Blizzard plate.
