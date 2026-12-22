import { ownedArray, ownedMap, ownedSet, type OwnedArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { isBagCursorEmpty } from "./bag-containers";
import { canAccessRegion, canWriteRegion, isCombatLocked, isUnprotectedRegion } from "./frame-access";
import { createFrame, type Frame, type FrameMap, type FrameParent } from "./frames";
import { api, isSecret, reveal } from "./native";
import { fillNativeRegion } from "./native-placement";
import { protect, protectNative } from "./protect";

type ModifiedClick = (this: void, frame: Frame, button: string) => void;

type ContainerItemButton = FrameMap["ItemButton"] & {
    SetHasItem(this: object, hasItem: boolean): void;
    OnModifiedClick?: ModifiedClick;
};

interface SlotInput {
    readonly button: ContainerItemButton;
    readonly bag: number;
    readonly slot: number;
    readonly modifiedClick?: ModifiedClick;
    host?: Frame;
    hasItem?: boolean;
    actions?: boolean;
}

interface BagInput {
    readonly parent: Frame;
    readonly slots: OwnedArray<SlotInput>;
    size: number;
}

export interface BagSlotInputPool {
    /** Whether all currently placed buttons and anchors can be moved during combat. */
    canRelayout(this: void): boolean;
    /** The number of prepared inputs currently available for a container. */
    capacity(this: void, bag: number): number;
    /** Prepare the slots outside combat. False means the caller should retry after unlock. */
    warm(this: void, bag: number, size: number, budget?: number): Result<boolean>;
    /** Place a prepared native input over its visual host. False means placement is deferred. */
    place(this: void, bag: number, slot: number, host: Frame, hasItem: boolean, actions?: boolean): Result<boolean>;
    /** Hide this host's input without disturbing another host that already owns it. */
    hide(this: void, bag: number, slot: number, host: Frame): Result<boolean>;
    /** Hide every input and release its host once layout writes are available. */
    clear(this: void): Result<boolean>;
}

function whole(this: void, value: number): boolean {
    return !isSecret(value) && Number.isFinite(value) && Math.floor(value) === value;
}

export type BagSlotHover = (this: void, bag: number, slot: number, hovered: boolean) => void;

// Blizzard checks automatic comparison both during SetBagItem and immediately after it.
// A post-hook on OnEnter is too late. Keep the one permanent callback free of pool/host references.
const modifierOnlySlots = ownedSet<FrameParent>();
let comparisonHook = false;

function suppressComparison(this: void, tooltip: unknown) {
    if (modifierOnlySlots.size === 0) return;
    const frame = reveal(tooltip) as (Frame & NonNullable<typeof api.GameTooltip>) | undefined;
    if (frame === undefined || frame !== api.GameTooltip || !canWriteRegion(frame)) return;
    const owner = reveal(frame.GetOwner?.());
    if (owner !== undefined && modifierOnlySlots.has(owner)) api.GameTooltip_SuppressAutomaticCompareItem?.(frame);
}

function installComparisonHook() {
    if (comparisonHook) return true;
    const pre = reveal(api.TooltipDataProcessor?.AddTooltipPreCall);
    const item = reveal(api.Enum?.TooltipDataType?.Item);
    if (!pre || item === undefined || !api.GameTooltip_SuppressAutomaticCompareItem) return false;
    comparisonHook = protect(() => pre(item, tooltip => { protectNative(suppressComparison, tooltip); })).ok;
    return comparisonHook;
}

/**
 * Native ContainerFrameItemButtonTemplate inputs keep fixed bag and slot IDs.
 * Their parent has zero alpha so the caller can draw the visual in JSX while
 * the Blizzard template owns clicks, drag and drop, modified clicks and tooltips.
 */
export function createBagSlotInputPool(this: void, parent: Frame, onHover?: BagSlotHover,
    options?: {
        readonly suppressAutomaticComparison?: boolean;
        /** Accept a dress-up left click on a live slot outside combat. Return false to keep the template's action. */
        readonly onPreview?: (this: void, bag: number, slot: number) => boolean;
    }): BagSlotInputPool {
    const onPreview = options?.onPreview;
    const modifierOnly = options?.suppressAutomaticComparison === true && installComparisonHook();
    const bags = ownedMap<number, BagInput>();
    const tracked = onHover === undefined && onPreview === undefined ? undefined : ownedMap<Frame, SlotInput>();
    let hovered: SlotInput | undefined;

    // Only the pool's own template instances dispatch here. Never replace the shared mixin
    // or the button's OnClick, which also handles normal item use and dragging.
    function modifiedClick(this: void, frame: Frame, button: string) {
        const input = tracked?.get(frame);
        if (!input) return;
        if (onPreview && input.host && input.actions && input.hasItem && button === "LeftButton" &&
            !isCombatLocked() && reveal(api.IsModifiedClick?.("DRESSUP")) === true &&
            reveal(api.IsModifiedClick?.("EXPANDITEM")) !== true &&
            reveal(api.IsModifiedClick?.("CHATLINK")) !== true && reveal(api.IsModifiedClick?.("SPLITSTACK")) !== true &&
            isBagCursorEmpty()) {
            const [ok, accepted] = protectNative(onPreview, input.bag, input.slot);
            if (ok && accepted === true) return;
        }
        input.modifiedClick?.(frame, button);
    }

    function clearHover() {
        const input = hovered;
        if (input === undefined) return;
        hovered = undefined;
        onHover?.(input.bag, input.slot, false);
    }

    function enter(this: void, button: Frame) {
        const input = tracked?.get(button);
        if (input === undefined || input.host === undefined || input.actions !== true || input === hovered) return;
        clearHover();
        hovered = input;
        onHover?.(input.bag, input.slot, true);
    }

    function leave(this: void, button: Frame) {
        if (hovered?.button === button) clearHover();
    }

    function hideInput(input: SlotInput, canUnanchor: boolean) {
        if (hovered === input) clearHover();
        input.button.Hide();
        if (modifierOnly) modifierOnlySlots.delete(input.button);
        input.host = undefined;
        if (canUnanchor) input.button.ClearAllPoints();
    }

    function createBag(bag: number): BagInput {
        const holder = createFrame("Frame", undefined, parent);
        holder.SetID(bag);
        holder.SetAlpha(0);
        const input = { parent: holder, slots: ownedArray<SlotInput>(), size: 0 };
        bags.set(bag, input);
        return input;
    }

    function warm(this: void, bag: number, size: number, budget = size): Result<boolean> {
        if (!whole(bag) || !whole(size) || size < 0 || !whole(budget) || budget < 0) return fail("Invalid bag capacity");
        const current = bags.get(bag);
        if (current?.size === size || current === undefined && size === 0) return ok(true);
        if (isCombatLocked()) return ok(false);
        if (!canAccessRegion(parent)) return fail("Bag input parent is inaccessible");
        return protect(() => {
            const input = current ?? createBag(bag);
            const slots = input.slots;
            const prepared = Math.min(size, slots.length + budget);
            for (let index = slots.length; index < prepared; index += 1) {
                // Blizzard's template reads the bag from its parent when no
                // explicit bag attribute is set. The parent never changes IDs.
                const button = createFrame("ItemButton", undefined, input.parent,
                    "ContainerFrameItemButtonTemplate", index + 1) as ContainerItemButton;
                const original = onPreview ? button.OnModifiedClick : undefined;
                const entry: SlotInput = { button, bag, slot: index + 1, modifiedClick: original };
                tracked?.set(button, entry);
                if (typeof original === "function") button.OnModifiedClick = modifiedClick;
                if (onHover !== undefined) {
                    button.HookScript("OnEnter", enter);
                    button.HookScript("OnLeave", leave);
                }
                slots.push(entry);
            }
            for (let index = size; index < input.size; index += 1) {
                const entry = slots[index];
                if (entry.host !== undefined) hideInput(entry, true);
            }
            input.size = prepared;
            return prepared === size;
        });
    }

    function place(this: void, bag: number, slot: number, host: Frame,
        hasItem: boolean, actions = true): Result<boolean> {
        if (!whole(bag) || !whole(slot) || slot < 1) return fail("Invalid bag slot");
        const input = bags.get(bag);
        if (input === undefined || slot > input.size) return ok(false);
        const entry = input.slots[slot - 1];
        if (entry.host === host && entry.hasItem === hasItem && entry.actions === actions) return ok(true);
        const button = entry.button;
        if (!canAccessRegion(host) || !canAccessRegion(button)) return fail("Bag slot is inaccessible");
        if (isCombatLocked() && (!isUnprotectedRegion(button) || !isUnprotectedRegion(host))) return ok(false);
        return protect(() => {
            if (entry.host !== host) {
                if (entry.host !== undefined) hideInput(entry, true);
                else button.ClearAllPoints();
                fillNativeRegion(button, host);
                const level = reveal(host.GetFrameLevel());
                if (level !== undefined) button.SetFrameLevel(level + 1);
            }
            if (entry.hasItem !== hasItem) {
                button.SetHasItem(hasItem);
                entry.hasItem = hasItem;
            }
            if (entry.actions !== actions) {
                if (!actions && hovered === entry) clearHover();
                button.SetMouseClickEnabled(actions);
                button.SetMouseMotionEnabled(true);
                entry.actions = actions;
            }
            if (modifierOnly) modifierOnlySlots.add(button);
            button.Show();
            entry.host = host;
            return true;
        });
    }

    function hide(this: void, bag: number, slot: number, host: Frame): Result<boolean> {
        if (!whole(bag) || !whole(slot) || slot < 1) return fail("Invalid bag slot");
        const entry = bags.get(bag)?.slots[slot - 1];
        if (entry === undefined || entry.host !== host) return ok(true);
        if (!canWriteRegion(entry.button)) return ok(false);
        return protect(() => {
            hideInput(entry, !isCombatLocked());
            return true;
        });
    }

    function clear(this: void): Result<boolean> {
        if (isCombatLocked()) return ok(false);
        return protect(() => {
            for (const [, input] of bags) {
                for (const entry of input.slots) {
                    hideInput(entry, true);
                }
            }
            return true;
        });
    }

    function canRelayout(this: void): boolean {
        if (!isCombatLocked()) return true;
        for (const [, input] of bags) {
            for (const entry of input.slots) {
                const host = entry.host;
                if (host !== undefined && (!isUnprotectedRegion(entry.button) || !isUnprotectedRegion(host))) return false;
            }
        }
        return true;
    }

    return { canRelayout, capacity: bag => bags.get(bag)?.size ?? 0, warm, place, hide, clear };
}
