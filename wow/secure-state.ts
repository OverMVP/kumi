import { fail, ok, type Result } from "../src/result";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { createdWithSecureStateHandler, type Frame } from "./frames";
import { hookScript } from "./native-hooks";
import { luaString } from "./lua-string";
import { api, isSecret, reveal } from "./native";
import {
    attributeName, installSecure, missingInput, positiveInteger, readableArray, scriptOf, secureFrame, secureUpdate, type SecureButton,
    type SecureFrame, type SecureInstallation, type SecureOptions, type SecureTransaction,
} from "./secure-transaction";

export interface StateDriverInstallation extends SecureInstallation {
    update(this: void, macroCondition: string): Result<void>;
}

export interface SecureActionPagingOptions extends SecureOptions {
    buttons: readonly SecureButton[];
    slotsPerPage: number;
    macroCondition: string;
    /** Called with the page the driver selected, also in combat, so unprotected visuals can follow the buttons. */
    onPage?(this: void, page: number): void;
}

// The client's state driver stores numeric states as numbers.
function readPage(value: unknown): number | undefined {
    const page = reveal(value);
    return typeof page === "number" && page > 0 && Math.floor(page) === page ? page : undefined;
}

const childState = "_childupdate-actionpage";
const pageState = "_onstate-page";
const pageBody = `if type(newstate) == "number" and newstate > 0 then
    control:ChildUpdate("actionpage", newstate)
end`;

export function isMacroCondition(condition: string): boolean {
    return !isSecret(condition) && typeof condition === "string" && luaString.match(condition, "%S") !== undefined
        && luaString.match(condition, "%z") === undefined;
}

export function driverKey(state: string) {
    return "state driver " + state;
}

export function hasSecureStateHandler(frame: SecureFrame): boolean {
    const script = scriptOf(frame, "OnAttributeChanged");
    return typeof script === "function" && (createdWithSecureStateHandler(frame) || script === api.SecureHandler_StateOnAttributeChanged);
}

export function hasCreatedSecureStateHandler(frame: SecureFrame): boolean {
    return createdWithSecureStateHandler(frame) && typeof scriptOf(frame, "OnAttributeChanged") === "function";
}

export function registerSecureStateDriver(transaction: SecureTransaction, frame: SecureFrame, state: string, macroCondition: string): Result<void> {
    const reserved = transaction.claim(frame, driverKey(state));
    if (!reserved.ok) return reserved;
    if (state === "visibility") {
        const shown = reveal(frame.IsShown());
        if (typeof shown !== "boolean") return fail("Secure frame visibility is unreadable");
        transaction.defer(() => {
            if (shown) frame.Show();
            else frame.Hide();
        });
    }
    const attribute = transaction.capture(frame, state === "visibility" ? "statehidden" : "state-" + state);
    if (!attribute.ok) return attribute;
    transaction.defer(() => api.UnregisterStateDriver(frame, state));
    api.RegisterStateDriver(frame, state, macroCondition);
    return ok(undefined);
}

function driver(frame: SecureFrame, state: string, macroCondition: string, dispose: SecureInstallation["dispose"],
    update: (this: void, run: (this: void) => Result<void>) => Result<void>): StateDriverInstallation {
    let condition = macroCondition;
    return {
        dispose,
        update: next => update(() => {
            if (!isMacroCondition(next)) return fail("A nonempty, readable macro condition is required");
            if (next === condition) return ok(undefined);
            const result = secureUpdate(transaction => {
                const previous = condition;
                transaction.defer(() => api.RegisterStateDriver(frame, state, previous));
                api.RegisterStateDriver(frame, state, next);
                return ok(undefined);
            });
            if (result.ok) condition = next;
            return result;
        }),
    };
}

export function stateDriver(this: void, frame: SecureFrame, state: string, macroCondition: string,
    options: SecureOptions = {}): Result<StateDriverInstallation> {
    if (!attributeName(state) || !isMacroCondition(macroCondition)) return fail("A readable state name and macro condition are required");
    return installSecure(frame, driverKey(state), options, [macroCondition], (transaction, dispose, update) => {
        const valid = secureFrame(frame);
        if (!valid.ok) return valid;
        const registered = registerSecureStateDriver(transaction, frame, state, macroCondition);
        return registered.ok ? ok(driver(frame, state, macroCondition, dispose, update)) : registered;
    });
}

export function secureActionPaging(this: void, header: SecureFrame, options: SecureActionPagingOptions): Result<StateDriverInstallation> {
    const { buttons: supplied, slotsPerPage, macroCondition } = options;
    const buttons = supplied as OwnedReadonlyArray<SecureButton>;
    if (!positiveInteger(slotsPerPage) || !readableArray(buttons) || buttons.length === 0
        || buttons.length > slotsPerPage || new Set(buttons).size !== buttons.length || !isMacroCondition(macroCondition)) {
        return fail("Secure paging requires distinct buttons, a page size and a readable macro condition");
    }
    return installSecure(header, driverKey("page"), options, ["paging", slotsPerPage, macroCondition, options.onPage ?? missingInput, ...buttons],
        (transaction, dispose, update) => {
        const valid = secureFrame(header, true);
        if (!valid.ok) return valid;
        if (!hasSecureStateHandler(header)) {
            return fail("Secure paging requires a SecureHandlerStateTemplate header");
        }
        for (const button of buttons) {
            const child = secureFrame(button);
            if (!child.ok) return child;
            if (reveal(button.GetParent()) !== header) return fail("Secure paging buttons must be direct children of the header");
        }

        const body = `self:SetAttribute("action", self:GetAttribute("index") + (message - 1) * ${slotsPerPage})`;
        for (let index = 0; index < buttons.length; index++) {
            const button = buttons[index];
            const position = transaction.write(button, "index", index + 1);
            if (!position.ok) return position;
            const updateChild = transaction.write(button, childState, body);
            if (!updateChild.ok) return updateChild;
            // Undo runs in reverse: the slot comes back before the handler leaves, so a button that watches the
            // handler sees its own slot again when the paging lets go.
            const action = transaction.capture(button, "action");
            if (!action.ok) return action;
        }
        const page = transaction.write(header, "state-page");
        if (!page.ok) return page;
        const handler = transaction.write(header, pageState, pageBody);
        if (!handler.ok) return handler;
        const registered = registerSecureStateDriver(transaction, header, "page", macroCondition);
        if (!registered.ok) return registered;
        const onPage = options.onPage;
        if (onPage !== undefined) {
            const observed = hookScript(header as Frame, "OnAttributeChanged", (_self, name, value) => {
                if (name !== "state-page") return;
                const page = readPage(value);
                if (page !== undefined) onPage(page);
            }, options.scope ?? currentScope());
            if (!observed.ok) return observed;
            transaction.defer(observed.value);
            const initial = readPage(header.GetAttribute("state-page"));
            if (initial !== undefined) onPage(initial);
        }
        return ok(driver(header, "page", macroCondition, dispose, update));
    });
}
