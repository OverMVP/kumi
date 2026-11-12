import { fail, ok } from "../src";
import { api, reveal } from "./native";
import { protect } from "./protect";

const defaultMacroIcon = 134400;

function createMacroBook() {
    function limits() {
        const limits = api.Constants?.MacroConsts;
        return { account: limits?.MAX_ACCOUNT_MACROS ?? 120, character: limits?.MAX_CHARACTER_MACROS ?? 30 };
    }

    function read(index: number): { name?: string; icon?: number; body?: string } {
        const get = api.GetMacroInfo;
        if (get === undefined) return {};
        const [name, icon, body] = get(index);
        return { name: reveal(name), icon: reveal(icon), body: reveal(body) };
    }

    function index(name: string) {
        const find = api.GetMacroIndexByName;
        if (find !== undefined) {
            const value = reveal(find(name));
            return value !== undefined && value > 0 ? value : undefined;
        }
        const counts = api.GetNumMacros;
        if (counts === undefined) return;
        const [account, character] = counts();
        const { account: characterOffset } = limits();
        for (let slot = 1; slot <= account; slot++) {
            if (read(slot).name === name) return slot;
        }
        for (let slot = 1; slot <= character; slot++) {
            if (read(characterOffset + slot).name === name) return characterOffset + slot;
        }
    }

    function freeSlots() {
        const counts = api.GetNumMacros;
        if (counts === undefined) return { account: 0, character: 0 };
        const [account, character] = counts();
        const maximum = limits();
        return { account: maximum.account - account, character: maximum.character - character };
    }

    function iconID(icon: string | number) {
        if (typeof icon === "number") return icon > 0 ? icon : defaultMacroIcon;
        const fileID = api.GetFileIDFromPath;
        if (typeof fileID !== "function") return defaultMacroIcon;
        let value = reveal(fileID(icon));
        if ((value === undefined || value <= 0) && !icon.endsWith(".blp")) value = reveal(fileID(icon + ".blp"));
        return value !== undefined && value > 0 ? value : defaultMacroIcon;
    }

    function create(name: string, icon: number, body: string, perCharacter: boolean) {
        const call = api.CreateMacro;
        if (call === undefined) return fail("CreateMacro is unavailable");
        if (api.InCombatLockdown() === true) return fail("Cannot create macros in combat");
        const result = protect(() => call(name, icon, body, perCharacter));
        if (!result.ok) return result;
        const slot = reveal(result.value);
        return slot !== undefined && slot > 0 ? ok(slot) : fail("The client did not create the macro");
    }

    function edit(slot: number, name: string, icon?: number, body?: string) {
        const call = api.EditMacro;
        if (call === undefined) return fail("EditMacro is unavailable");
        if (api.InCombatLockdown() === true) return fail("Cannot edit macros in combat");
        const result = protect(() => call(slot, name, icon, body));
        if (!result.ok) return result;
        return result.value === undefined || result.value > 0 ? ok(result.value) : fail("The client did not edit the macro");
    }

    function pickup(name: string) {
        const call = api.PickupMacro;
        if (call === undefined) return fail("PickupMacro is unavailable");
        if (api.InCombatLockdown() === true) return fail("Cannot pick up macros in combat");
        return protect(() => call(name));
    }

    return { index, read, freeSlots, iconID, create, edit, pickup };
}

export const macroBook = createMacroBook();
