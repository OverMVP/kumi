import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { createFrame, type Button, type Frame } from "./frames";
import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";
import type { SecureFrame } from "./secure-transaction";

export interface SecureGroupLayout {
    readonly width: number;
    readonly height: number;
    readonly gap: number;
    readonly horizontal?: boolean;
    readonly columns?: number;
    readonly columnGap?: number;
    readonly sort?: "index" | "name" | "role" | "group";
    readonly includePlayer?: boolean;
    readonly subgroup?: number;
}

interface SecureGroupHeaderOptions extends SecureGroupLayout {
    readonly group: "party" | "raid";
    readonly capacity: number;
    readonly pets?: boolean;
}

type HeaderFrame = Omit<Frame, "SetAttribute"> & Omit<SecureFrame, "SetAttribute"> & {
    SetAttribute(this: object, key: string, value?: unknown): void;
};
type UnitButton = Button & SecureFrame;

export interface SecureGroupHeader {
    readonly frame: Frame;
    update(this: void, layout: SecureGroupLayout): Result<void>;
    units(this: void): Result<OwnedReadonlyArray<string>>;
    /** Visit every prepared button, including hidden slots, until retirement. */
    visitButtons(this: void, visit: (this: void, button: Button & SecureFrame) => void): Result<void>;
    retire(this: void): Result<void>;
}

/** Prepare Blizzard-managed unit buttons. Roster events remain owned by the client's template. */
export function createSecureGroupHeader(this: void, parent: Frame, options: SecureGroupHeaderOptions): Result<SecureGroupHeader> {
    if (reveal(api.InCombatLockdown()) !== false) return fail("Secure group headers require an unlocked client");
    const { capacity, group, pets } = options;
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 40) return fail("Invalid secure group capacity");
    // Secure headers create children only while their ancestors are visible.
    const created = protect(() => createFrame("Frame", undefined, api.UIParent, pets ? "SecureGroupPetHeaderTemplate" : "SecureGroupHeaderTemplate") as HeaderFrame);
    if (!created.ok) return created;
    const header = created.value;
    let retired = false;

    function child(index: number): UnitButton | undefined {
        return reveal(header.GetAttribute("child" + String(index))) as UnitButton | undefined;
    }

    function update(this: void, layout: SecureGroupLayout): Result<void> {
        if (retired || reveal(api.InCombatLockdown()) !== false) return fail("Secure group layout requires an unlocked header");
        const { width, height, gap, horizontal, subgroup, includePlayer, columns = 1, columnGap = 0 } = layout;
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0
            || !Number.isFinite(gap) || gap < 0 || !Number.isFinite(columnGap) || columnGap < 0
            || !Number.isInteger(columns) || columns < 1 || columns > capacity
            || (subgroup !== undefined && (!Number.isInteger(subgroup) || subgroup < 1 || subgroup > 8))) {
            return fail("Invalid secure group layout");
        }
        return protect(() => {
            header.SetAttribute("_ignore", true);
            header.SetAttribute("template", "SecureUnitButtonTemplate");
            header.SetAttribute("showParty", group === "party");
            header.SetAttribute("showRaid", group === "raid");
            header.SetAttribute("showSolo", false);
            header.SetAttribute("showPlayer", includePlayer === true);
            header.SetAttribute("groupFilter", subgroup === undefined ? undefined : String(subgroup));
            const sortNames = layout.sort === "name" || (group === "raid" && layout.sort === "role");
            header.SetAttribute("sortMethod", sortNames ? "NAME" : "INDEX");
            header.SetAttribute("groupBy", layout.sort === "role" && !pets ? "ASSIGNEDROLE" : layout.sort === "group" ? "GROUP" : undefined);
            header.SetAttribute("groupingOrder", layout.sort === "role" && !pets ? "TANK,HEALER,DAMAGER,NONE" : layout.sort === "group" ? "1,2,3,4,5,6,7,8" : undefined);
            header.SetAttribute("point", horizontal ? "LEFT" : "TOP");
            header.SetAttribute("xOffset", horizontal ? gap : 0);
            header.SetAttribute("yOffset", horizontal ? 0 : -gap);
            header.SetAttribute("maxColumns", columns);
            header.SetAttribute("unitsPerColumn", Math.ceil(capacity / columns));
            header.SetAttribute("columnSpacing", columnGap);
            header.SetAttribute("columnAnchorPoint", horizontal ? "TOP" : "LEFT");
            header.SetAttribute("initialConfigFunction", `self:SetWidth(${width})\nself:SetHeight(${height})`);
            header.SetAttribute("_initialAttributeNames", "*type1,*type2,useOnKeyDown");
            header.SetAttribute("_initialAttribute-*type1", "target");
            header.SetAttribute("_initialAttribute-*type2", "togglemenu");
            header.SetAttribute("_initialAttribute-useOnKeyDown", false);
            for (let index = 1; index <= capacity; index++) {
                const button = child(index);
                button?.ClearAllPoints();
                button?.SetSize(width, height);
            }
            const needsButtons = child(capacity) === undefined;
            if (needsButtons) header.SetAttribute("startingIndex", 1 - capacity);
            header.SetAttribute("_ignore");
            header.Hide();
            header.Show();
            if (needsButtons) header.SetAttribute("startingIndex", 1);
            for (let index = 1; index <= capacity; index++) child(index)?.RegisterForClicks("LeftButtonUp", "RightButtonUp");
        });
    }

    function units(this: void): Result<OwnedReadonlyArray<string>> {
        return protect(() => {
            const result = ownedArray<string>();
            if (retired || reveal(header.IsVisible()) !== true) return result;
            for (let index = 1; index <= capacity; index++) {
                const button = child(index);
                if (button === undefined || reveal(button.IsShown()) !== true) continue;
                const unit = button.GetAttribute("unit");
                if (!isSecret(unit) && typeof unit === "string") result.push(unit);
            }
            return result;
        });
    }

    function retire(this: void): Result<void> {
        if (retired) return ok(undefined);
        if (reveal(api.InCombatLockdown()) !== false) return fail("Secure group headers can only be retired outside combat");
        const stopped = protect(() => { header.Hide(); header.UnregisterAllEvents(); });
        if (stopped.ok) retired = true;
        return stopped;
    }

    function visitButtons(this: void, visit: (this: void, button: UnitButton) => void): Result<void> {
        return protect(() => {
            if (retired) return;
            for (let index = 1; index <= capacity; index++) {
                const button = child(index);
                if (button !== undefined) visit(button);
            }
        });
    }

    const hidden = protect(() => header.SetAlpha(0));
    const configured = hidden.ok ? update(options) : hidden;
    if (!configured.ok) {
        const stopped = retire();
        return stopped.ok ? configured : stopped;
    }
    const mounted = protect(() => {
        if (child(capacity) === undefined) return fail("The client did not prepare every secure group button");
        header.SetParent(parent);
        header.SetAlpha(1);
        return ok(undefined);
    });
    const attached = mounted.ok ? mounted.value : mounted;
    if (!attached.ok) {
        const stopped = retire();
        return stopped.ok ? attached : stopped;
    }
    return ok({ frame: header, update, units, visitButtons, retire });
}
