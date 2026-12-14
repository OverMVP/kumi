import { ownedArray, type OwnedArray, type OwnedMap, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { isSecret, reveal } from "./native";
import { driverKey, hasSecureStateHandler, isMacroCondition, registerSecureStateDriver } from "./secure-state";
import {
    attributeName, installSecure, SecureTransaction, secureFrame,
    type SecureFrame, type SecureInstallation, type SecureOptions, type SecureScript,
} from "./secure-transaction";

declare const frameHandle: unique symbol;
declare const snippetEvent: unique symbol;

type SecurePoint = "TOP" | "BOTTOM" | "LEFT" | "RIGHT" | "CENTER" | "TOPLEFT" | "TOPRIGHT" | "BOTTOMLEFT" | "BOTTOMRIGHT";
export type SecureSnippetValue = string | number | boolean | SecureFrameHandle;

/** A handle supplied by WoW to a compiled snippet. */
export interface SecureFrameHandle {
    readonly [frameHandle]: never;
    GetFrameRef(this: object, name: string): SecureFrameHandle | undefined;
    GetAttribute<Value extends SecureSnippetValue = SecureSnippetValue>(this: object, name: string): Value | undefined;
    SetAttribute(this: object, name: string, value?: SecureSnippetValue): void;
    Show(this: object): void;
    Hide(this: object): void;
    IsShown(this: object): boolean;
    IsUnderMouse(this: object, recursive?: boolean): boolean;
    GetName(this: object): string | undefined;
    GetParent(this: object): SecureFrameHandle | undefined;
    Raise(this: object): void;
    SetBindingClick(this: object, priority: boolean, key: string, name: string | SecureFrameHandle, button?: string): void;
    SetBinding(this: object, priority: boolean, key: string, action?: string): void;
    ClearBindings(this: object): void;
    SetHeight(this: object, height: number): void;
    ClearAllPoints(this: object): void;
    SetPoint(this: object, point: SecurePoint, relativeTo?: SecureFrameHandle, relativePoint?: SecurePoint, x?: number, y?: number): void;
    ChildUpdate(this: object, scriptId: string, message?: SecureSnippetValue): void;
}

type HoverArgs = [self: SecureFrameHandle, control: SecureFrameHandle];
type EventArgs = {
    OnClick: [self: SecureFrameHandle, button: string, down: boolean, control: SecureFrameHandle];
    PostClick: [self: SecureFrameHandle, message: SecureSnippetValue, button: string, down: boolean, control: SecureFrameHandle];
    OnEnter: HoverArgs;
    OnLeave: HoverArgs;
    OnShow: HoverArgs;
    OnHide: HoverArgs;
    state: [self: SecureFrameHandle, stateid: string, newstate: string | number | boolean | undefined, control: SecureFrameHandle];
    childUpdate: [self: SecureFrameHandle, scriptid: string, message: SecureSnippetValue | undefined, control: SecureFrameHandle];
};

export type SecureSnippetEvent = keyof EventArgs;
type SnippetReturn<Event extends SecureSnippetEvent> = Event extends "OnClick"
    ? void | false | string | readonly [button: false | string | undefined, message: SecureSnippetValue | undefined]
    : Event extends SecureScript ? void | false : void;
type SnippetBody<Event extends SecureSnippetEvent> = (this: void, ...args: EventArgs[Event]) => SnippetReturn<Event>;

export interface SecureSnippet<Event extends SecureSnippetEvent = SecureSnippetEvent> {
    readonly [snippetEvent]: Event;
}

export interface SecureSnippetOptions<Event extends SecureSnippetEvent> {
    event: Event;
    refs?: Readonly<Record<string, SecureFrame>>;
}

export interface WrapSecureSnippetOptions extends SecureOptions {
    after?: SecureSnippet<"PostClick">;
}

type Reference = readonly [label: string, frame: SecureFrame];

interface SnippetCode {
    readonly event: SecureSnippetEvent;
    readonly body: string;
    readonly refs: OwnedReadonlyArray<Reference>;
}

const compiled = new WeakMap<SecureSnippet, SnippetCode>();

/** Build-time marker lowered by the Kumi compiler. */
export function secureSnippet<Event extends SecureSnippetEvent>(this: void, body: SnippetBody<Event>,
    options: SecureSnippetOptions<Event>): SecureSnippet<Event>;
export function secureSnippet(this: void, body: SnippetBody<"OnClick">,
    options?: Omit<SecureSnippetOptions<"OnClick">, "event">): SecureSnippet<"OnClick">;
export function secureSnippet(this: void, body: unknown, options?: Partial<SecureSnippetOptions<SecureSnippetEvent>>): SecureSnippet {
    const snippet = {} as SecureSnippet;
    if (!isSecret(body) && typeof body === "string") {
        const refs = options?.refs;
        const values = ownedArray<Reference>();
        if (refs !== undefined) {
            for (const name of Object.keys(refs).sort()) values.push([name, refs[name]]);
        }
        compiled.set(snippet, { event: options?.event ?? "OnClick", body, refs: values });
    }
    return snippet;
}

function decode(snippet: SecureSnippet): Result<SnippetCode> {
    const code = compiled.get(snippet);
    return code === undefined ? fail("The secureSnippet callback must be compiled before installation") : ok(code);
}

function isWrapEvent(event: SecureSnippetEvent): event is SecureScript {
    return event === "OnClick" || event === "OnEnter" || event === "OnLeave" || event === "OnShow" || event === "OnHide";
}

interface SharedReference {
    readonly frame: SecureFrame;
    readonly transaction: SecureTransaction;
    count: number;
    handle?: unknown;
}

const references = new WeakMap<SecureFrame, OwnedMap<string, SharedReference>>();

function retainRef(transaction: SecureTransaction, control: SecureFrame, [label, frame]: Reference): Result<void> {
    if (!attributeName(label)) return fail("Invalid secure frame reference: " + label);
    const valid = secureFrame(frame);
    if (!valid.ok) return valid;

    let refs = references.get(control);
    if (refs === undefined) {
        refs = new Map<string, SharedReference>() as OwnedMap<string, SharedReference>;
        references.set(control, refs);
    }
    const attribute = "frameref-" + label;
    const previous = refs.get(label);
    if (previous !== undefined) {
        const current = control.GetAttribute(attribute);
        if (previous.frame !== frame || previous.handle === undefined || isSecret(current) || current !== previous.handle) {
            return fail("Secure frame reference already belongs to another installation: " + label);
        }
    }

    const entry = previous ?? { frame, transaction: new SecureTransaction(), count: 0 };
    entry.count++;
    refs.set(label, entry);
    transaction.defer(() => {
        if (entry.count > 1) {
            entry.count--;
            return;
        }
        const released = entry.transaction.dispose();
        if (released.ok && refs.get(label) === entry) refs.delete(label);
        return released;
    });
    if (previous !== undefined) return ok(undefined);

    const result = entry.transaction.ref(control, label, frame);
    if (result.ok) entry.handle = control.GetAttribute(attribute);
    return result;
}

function retainRefs(transaction: SecureTransaction, control: SecureFrame, refs: OwnedReadonlyArray<Reference>): Result<void> {
    for (const ref of refs) {
        const installed = retainRef(transaction, control, ref);
        if (!installed.ok) return installed;
    }
    return ok(undefined);
}

function signature(code: SnippetCode) {
    const refs = code.refs.flatMap(([label, frame]) => [label, frame]) as OwnedArray<string | SecureFrame>;
    return [code.event, code.body, code.refs.length, ...refs] as OwnedArray<string | number | SecureFrame>;
}

export function wrapSecureSnippet(this: void, frame: SecureFrame, control: SecureFrame, snippet: SecureSnippet<SecureScript>,
    options: WrapSecureSnippetOptions = {}): Result<SecureInstallation> {
    const before = decode(snippet);
    if (!before.ok) return before;
    const { event, body, refs } = before.value;
    if (!isWrapEvent(event)) return fail("The secure snippet is not a supported wrapped script");
    const after = options.after === undefined ? ok(undefined) : decode(options.after);
    if (!after.ok) return after;
    const post = after.value;
    if (post !== undefined && (event !== "OnClick" || post.event !== "PostClick")) {
        return fail("A PostClick snippet requires an OnClick wrapper");
    }

    return installSecure(frame, event, options, [control, ...signature(before.value), ...(post === undefined ? [] : signature(post))],
        (transaction, dispose) => {
            const target = secureFrame(frame);
            if (!target.ok) return target;
            const header = secureFrame(control, true);
            if (!header.ok) return header;
            const linked = retainRefs(transaction, control, post === undefined ? refs : [...refs, ...post.refs] as OwnedArray<Reference>);
            if (!linked.ok) return linked;
            const wrapped = transaction.wrap(frame, event, control, body, post?.body);
            return wrapped.ok ? ok({ dispose }) : wrapped;
        });
}

export function secureStateSnippet(this: void, frame: SecureFrame, state: string, macroCondition: string, snippet: SecureSnippet<"state">,
    options: SecureOptions = {}): Result<SecureInstallation> {
    const decoded = decode(snippet);
    if (!decoded.ok) return decoded;
    const code = decoded.value;
    if (code.event !== "state" || !attributeName(state) || state === "visibility" || !isMacroCondition(macroCondition)) {
        return fail("A secure state snippet requires a named attribute state and readable macro condition");
    }
    return installSecure(frame, driverKey(state), options, [macroCondition, ...signature(code)], (transaction, dispose) => {
        const valid = secureFrame(frame, true);
        if (!valid.ok) return valid;
        if (!hasSecureStateHandler(frame)) return fail("A secure state snippet requires a SecureHandlerStateTemplate frame");
        const name = "_onstate-" + state;
        const occupied = frame.GetAttribute(name);
        if (isSecret(occupied) || occupied !== undefined) return fail("Secure handler already exists: " + name);
        const linked = retainRefs(transaction, frame, code.refs);
        if (!linked.ok) return linked;
        const reset = transaction.write(frame, "state-" + state);
        if (!reset.ok) return reset;
        const handler = transaction.setHandler(frame, name, code.body);
        if (!handler.ok) return handler;
        const driver = registerSecureStateDriver(transaction, frame, state, macroCondition);
        return driver.ok ? ok({ dispose }) : driver;
    });
}

export function secureChildUpdateSnippet(this: void, frame: SecureFrame, control: SecureFrame, scriptId: string,
    snippet: SecureSnippet<"childUpdate">, options: SecureOptions = {}): Result<SecureInstallation> {
    const decoded = decode(snippet);
    if (!decoded.ok) return decoded;
    const code = decoded.value;
    if (code.event !== "childUpdate" || !attributeName(scriptId)) return fail("A child update snippet requires a readable script id");
    const name = "_childupdate-" + scriptId;
    return installSecure(frame, name, options, [control, ...signature(code)], (transaction, dispose) => {
        const child = secureFrame(frame);
        if (!child.ok) return child;
        const header = secureFrame(control, true);
        if (!header.ok) return header;
        if (reveal(frame.GetParent()) !== control) return fail("A child update snippet requires a direct child of its control frame");
        const linked = retainRefs(transaction, control, code.refs);
        if (!linked.ok) return linked;
        const handler = transaction.setHandler(frame, name, code.body);
        return handler.ok ? ok({ dispose }) : handler;
    });
}

/** Attach a set of scripts to one controller, with a single rollback and combat cleanup. */
export function wrapSecureSnippets(this: void, frame: SecureFrame, control: SecureFrame,
    snippets: readonly SecureSnippet<SecureScript>[], options: SecureOptions = {}): Result<SecureInstallation> {
    const group = snippets as OwnedReadonlyArray<SecureSnippet<SecureScript>>;
    if (isSecret(group) || group.length === 0) return fail("Expected at least one secure script");
    const scripts = ownedArray<SnippetCode>();
    const identity = ownedArray<unknown>([control]);
    let key = "scripts";
    for (const snippet of group) {
        const decoded = decode(snippet);
        if (!decoded.ok) return decoded;
        const code = decoded.value;
        if (!isWrapEvent(code.event)) return fail("Unsupported secure script");
        scripts.push(code);
        key += ":" + code.event;
        for (const value of signature(code)) identity.push(value);
    }
    return installSecure(frame, key, options, identity, (transaction, dispose) => {
        const target = secureFrame(frame);
        if (!target.ok) return target;
        const header = secureFrame(control, true);
        if (!header.ok) return header;
        for (const code of scripts) {
            const linked = retainRefs(transaction, control, code.refs);
            if (!linked.ok) return linked;
            const wrapped = transaction.wrap(frame, code.event as SecureScript, control, code.body);
            if (!wrapped.ok) return wrapped;
        }
        return ok({ dispose });
    });
}
