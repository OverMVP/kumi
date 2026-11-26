
import { fail, ok, type Result, type Runtime, type RuntimeScope, type UIElement } from "@kumi/core";
import { presets } from "@kumi/animation";
import { useForm } from "@kumi/form";
import { createRouter } from "@kumi/router";
import { computed, ref } from "@kumi/state";
import { api, createFrame, mountNative, useAnimation, type Button } from "@kumi/wow";
import styles from "../../build/bar.styles";
import { actionIcon, actionName, actionOnCursor, canEdit, validateAction } from "./actions";
import { actionKind, readAppearance, readSlot, slotKeys, writeSlot, type Action, type Appearance, type BarStore } from "./state";

type Page = "/actions" | "/appearance";
interface EditorContext {
    readonly store: BarStore;
    readonly scope: RuntimeScope;
    navigate(this: void, path: Page): void;
    close(this: void): void;
    sync(this: void): Result<void>;
}
type DropButton = Button & { SetScript(this: object, event: "OnReceiveDrag", callback: (this: void) => void): void };

export interface Editor {
    toggle(this: void): void;
}

function status(result: Result<unknown>, message: string): string {
    return result.ok ? message : result.reason;
}

function save(context: EditorContext, change: (this: void) => Result<void>): Result<void> {
    if (!canEdit()) return fail("The action bar can only be edited outside combat.");
    const result = change();
    return result.ok ? context.sync() : result;
}

function shell(context: EditorContext, subtitle: string, page: UIElement) {
    return (
        <div className={styles.editor}>
            <span className={styles.brand}>Kumi Demo</span>
            <span className={styles.title} value={subtitle} />
            <div className={styles.row}>
                <button width={106} height={23} onClick={() => context.navigate("/actions")}>Actions</button>
                <button width={106} height={23} onClick={() => context.navigate("/appearance")}>Appearance</button>
                <button width={64} height={23} onClick={context.close}>Close</button>
            </div>
            {page}
        </div>
    );
}

function actionsPage(this: void, context: EditorContext) {
    const { store, scope } = context;
    const count = readAppearance(store.snapshot()).count;
    const selected = ref(0);
    const feedback = ref("Drag from bags, Toy Box or the spellbook onto a slot below.");
    const preview = () => readSlot(store.field(slotKeys[selected.value]).value);
    const name = computed(() => actionName(preview()));
    const flash = useAnimation(presets.popIn(), { motion: () => store.field("reducedMotion").value ? "reduced" : "full" });

    function assign(action: Action) {
        const valid = validateAction(action);
        if (!valid.ok) return valid;
        const result = save(context, () => writeSlot(store, selected.value, valid.value));
        if (result.ok) flash.play();
        return result;
    }

    function choose(index: number) {
        selected.value = index;
        const action = actionOnCursor();
        if (action === undefined) return;
        const result = assign(action);
        if (result.ok) api.ClearCursor();
        feedback.value = status(result, "Action assigned.");
    }

    const slotButtons: UIElement[] = [];
    for (let index = 0; index < count; index += 1) {
        const slot = index;
        slotButtons.push(<button width={31} height={24} value={String(slot + 1)}
            onClick={() => choose(slot)}
            ref={button => { if (button !== undefined) (button as DropButton).SetScript("OnReceiveDrag", () => choose(slot)); }} />);
    }

    const form = useForm({ defaultValues: { kind: "item", id: "" } });
    const kind = form.register("kind");

    return shell(context, "Quick bar", (
        <div className={styles.actions}>
            <div className={styles.row}>{slotButtons}</div>
            <div className={styles.preview} ref={flash.ref}>
                <image width={35} height={35} src={{ path: "Interface\\Icons\\INV_Misc_QuestionMark" }}
                    ref={texture => {
                        if (texture === undefined) return;
                        scope.watchEffect(() => { texture.SetTexture(actionIcon(preview())); });
                    }} />
                <div className={styles.caption}>
                    <span className={styles.copy} value={computed(() => "Slot " + String(selected.value + 1))} />
                    <span value={name} />
                </div>
            </div>
            <span className={styles.copy}>You can also enter an action ID.</span>
            <div className={styles.row}>
                <select label="Action type" width={95} height={24} value={kind.value} onChange={kind.onChange}>
                    <option value="item">Item</option>
                    <option value="toy">Toy</option>
                    <option value="spell">Spell</option>
                </select>
                <input label="Action ID" width={115} height={24} maxLetters={10} {...form.register("id")} />
                <button width={80} height={24} onClick={() => {
                    const result = form.submit(values => actionKind(values.kind)
                        ? assign({ kind: values.kind, id: Number(values.id.trim()) }) : fail("Choose an action type."));
                    feedback.value = status(result, "Action assigned.");
                }}>Assign</button>
                <button width={70} height={24} onClick={() => {
                    const result = save(context, () => writeSlot(store, selected.value));
                    feedback.value = status(result, "Slot cleared.");
                }}>Clear</button>
            </div>
            <span className={styles.copy} value={feedback} />
        </div>
    ));
}

function appearancePage(this: void, context: EditorContext) {
    const form = useForm({ defaultValues: readAppearance(context.store.snapshot()) });
    const feedback = ref("Changes are applied when you save.");
    const vertical = form.register("vertical");
    const reducedMotion = form.register("reducedMotion");

    function numberField(key: "count" | "size" | "opacity" | "x" | "y", label: string, min: number, max: number) {
        const binding = form.register(key);
        return (
            <div className={styles.row}>
                <span width={146} value={computed(() => label + "  " + String(binding.value.value))} />
                <input type="range" width={180} height={19} min={min} max={max} step={1} label={label}
                    value={binding.value} onChange={binding.onChange} />
            </div>
        );
    }

    return shell(context, "Bar appearance", (
        <div className={styles.appearance}>
            {numberField("count", "Slots", 1, 10)}
            {numberField("size", "Icon size", 26, 54)}
            {numberField("opacity", "Opacity", 30, 100)}
            {numberField("x", "Horizontal offset", -700, 700)}
            {numberField("y", "Vertical offset", 0, 550)}
            <div className={styles.row}>
                <input type="checkbox" label="Vertical bar" width={145} height={20} checked={vertical.value}
                    onChange={vertical.onChange} />
                <input type="checkbox" label="Reduce motion" width={145} height={20} checked={reducedMotion.value}
                    onChange={reducedMotion.onChange} />
            </div>
            <div className={styles.row}>
                <button width={94} height={24} onClick={() => {
                    const result = form.submit((values: Appearance) => save(context,
                        () => context.store.patch(readAppearance(values))));
                    feedback.value = status(result, "Appearance saved.");
                }}>Save</button>
                <span className={styles.copy} value={feedback} />
            </div>
        </div>
    ));
}

const pages = createRouter({
    pages: { "./actions/page.tsx": { default: actionsPage }, "./appearance/page.tsx": { default: appearancePage } },
    layouts: {},
    paths: ["/actions", "/appearance"] as const,
});

export function createEditor(runtime: Runtime, scope: RuntimeScope, store: BarStore,
    sync: (this: void) => Result<void>): Result<Editor> {
    if (!pages.ok) return pages;
    const router = pages.value;
    const host = createFrame("Frame", undefined, api.UIParent);
    host.SetFrameStrata("DIALOG");
    host.SetSize(464, 372);
    host.SetPoint("CENTER", api.UIParent, "CENTER", 0, 70);
    host.Hide();
    let page: Page = "/actions";
    let view: { dispose(this: void): Result<void> } | undefined;

    function close() {
        view?.dispose();
        view = undefined;
        host.Hide();
    }

    function navigate(path: Page) {
        close();
        page = path;
        host.Show();
        const mounted = mountNative(host, runtime, viewScope => router.render(path,
            { scope: viewScope, store, sync, navigate, close })!, { cssFlow: true, initialLayout: "sync" });
        if (mounted.ok) view = mounted.value;
        else {
            host.Hide();
            api.geterrorhandler()(mounted.reason);
        }
    }

    scope.onDispose(close);
    return ok({ toggle: () => {
        if (host.IsShown()) close();
        else navigate(page);
    } });
}
