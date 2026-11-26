
import { ok, type Result, type Runtime, type RuntimeScope, type UIElement } from "@kumi/core";
import { useForm } from "@kumi/form";
import { createRouter } from "@kumi/router";
import { computed, ref, type ReadonlyRef } from "@kumi/state";
import { api, createFrame, mountNative, type Button, type EventApi, type NativeViewOptions } from "@kumi/wow";
import styles from "../../build/bar.styles";
import { actionIcon, canEdit } from "./actions";
import type { BarCommands } from "./commands";
import { ActionIcon, Control } from "./controls";
import { searchActions, type SearchResult } from "./search";
import { appearanceDefaults, readAppearance, readSlot, slotKeys, type ActionKind, type Appearance, type BarStore } from "./state";

type Page = "/actions" | "/appearance";
interface EditorContext {
    readonly store: BarStore;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
    readonly commands: BarCommands;
    readonly locked: ReadonlyRef<boolean>;
    readonly path: Page;
    navigate(this: void, path: Page): void;
    close(this: void): void;
}
type DropButton = Button & { SetScript(this: object, event: "OnReceiveDrag", callback?: (this: void) => void): void };

export interface Editor {
    toggle(this: void): void;
}

const width = 520;
const height = 445;

function shell(context: EditorContext, content: UIElement) {
    return (
        <div className={styles.editor}>
            <div className={styles.header}>
                <span className={styles.brand}>Kumi Demo</span>
                <span className={styles.title}>Quick bar</span>
                <Control width={32} label="×" onClick={context.close} classes={styles.close} />
            </div>
            <div className={styles.tabs}>
                <Control width={86} label="Actions" checked={context.path === "/actions"} onClick={() => context.navigate("/actions")} />
                <Control width={108} label="Appearance" checked={context.path === "/appearance"} onClick={() => context.navigate("/appearance")} />
            </div>
            {content}
        </div>
    );
}

const sources = [
    { kind: "item", tab: "Bags" },
    { kind: "spell", tab: "Spells" },
    { kind: "toy", tab: "Toys" },
] as const;

function actionsPage(this: void, context: EditorContext) {
    const { store, scope, commands } = context;
    const count = readAppearance(store.snapshot()).count;
    const selected = ref(0);
    const kind = ref<ActionKind>("item");
    const actionId = ref(0);
    const results = ref<SearchResult[]>([]);
    const message = ref("");
    const searchForm = useForm({ defaultValues: { query: "" } });
    const query = searchForm.register("query");
    const searchJob = {};

    function refresh() {
        const rows = searchActions(kind.value, searchForm.formState.getValues("query"));
        results.value = rows;
        let selectedId = 0;
        for (const row of rows) if (row.id === actionId.value) selectedId = row.id;
        actionId.value = selectedId === 0 ? (rows[0]?.id ?? 0) : selectedId;
    }

    function queueSearch() {
        scope.frameJobs.queue(searchJob, refresh, { lane: "user", label: "Kumi Demo action search" });
    }

    scope.onDispose(() => { scope.frameJobs.cancel(searchJob); });
    for (const event of ["BAG_UPDATE_DELAYED", "TOYS_UPDATED", "SPELLS_CHANGED", "GET_ITEM_INFO_RECEIVED"] as const) {
        const subscribed = context.events.on(scope, event, queueSearch);
        if (!subscribed.ok) api.geterrorhandler()(subscribed.reason);
    }

    function pick(slot: number) {
        selected.value = slot;
        const dropped = commands.drop(slot);
        if (!dropped.ok) message.value = dropped.reason;
        else if (dropped.value) message.value = "Assigned to slot " + String(slot + 1);
    }

    function assign() {
        const id = actionId.value;
        if (id === 0) return;
        const result = commands.assign(selected.value, { kind: kind.value, id });
        message.value = result.ok ? "Assigned to slot " + String(selected.value + 1) : result.reason;
    }

    const slotButtons: UIElement[] = [];
    for (let index = 0; index < count; index += 1) {
        const slot = index;
        const stored = store.field(slotKeys[slot]);
        slotButtons.push(
            <Control width={38} height={38} classes={styles.slot} checked={computed(() => selected.value === slot)}
                accessibleLabel={"Slot " + String(slot + 1)} onClick={() => pick(slot)}
                ref={button => { if (button !== undefined) (button as DropButton).SetScript("OnReceiveDrag", () => pick(slot)); }}>
                <ActionIcon size={28} scope={scope} reduced={store.field("reducedMotion")} read={() => actionIcon(readSlot(stored.value))} />
            </Control>,
        );
    }

    const empty = computed(() => results.value.length === 0);
    const emptyText = computed(() => query.value.value === "" ? "Enter a name or ID, or drop an action onto a slot." : "No matching actions.");
    const assignDisabled = computed(() => context.locked.value || actionId.value === 0);
    const footer = computed(() => context.locked.value ? "Editing resumes after combat." : message.value);

    return shell(context, (
        <div className={styles.body}>
            <div className={styles.row}>{slotButtons}</div>
            <div className={styles.rule} />
            <div className={styles.row}>
                {sources.map(source => (
                    <Control key={source.kind} width={81} label={source.tab} checked={computed(() => kind.value === source.kind)}
                        onClick={() => { kind.value = source.kind; actionId.value = 0; message.value = ""; refresh(); }} />
                ))}
            </div>
            <input unstyled type="search" label="Action name or ID" placeholder="Search by name or ID" maxLetters={160}
                className={styles.search} value={query.value} onChange={value => {
                    query.onChange(value);
                    message.value = "";
                    queueSearch();
                }} onEnter={() => { refresh(); assign(); }} onEscape={context.close} />
            <div className={styles.results}>
                <span className={styles.copy} shown={empty} value={emptyText} />
                {results.value.map(row => (
                    <Control key={row.id} width={486} height={36} classes={styles.result}
                        checked={computed(() => row.id === actionId.value)} accessibleLabel={row.name}
                        onClick={() => { actionId.value = row.id; }}>
                        <div className={styles.resultBody}>
                            <ActionIcon size={24} scope={scope} read={() => row.icon} />
                            <span className={styles.resultName} value={row.name} />
                        </div>
                    </Control>
                ))}
            </div>
            <div className={styles.footer}>
                <span className={styles.feedback} value={footer} />
                <Control width={82} label="Assign" disabled={assignDisabled} classes={styles.primary} onClick={assign} />
                <Control width={64} label="Clear" disabled={context.locked} onClick={() => {
                    const result = commands.assign(selected.value);
                    message.value = result.ok ? "Slot cleared" : result.reason;
                }} />
            </div>
        </div>
    ));
}

const rangeSkin: NonNullable<NativeViewOptions["rangeSkin"]> = {
    control: styles.slider,
    caption: styles.copy,
    thumbSize: 12,
    render: () => ({ track: <div className={styles.track} />, fill: <div className={styles.fill} />, thumb: <div className={styles.thumb} /> }),
};

function appearancePage(this: void, context: EditorContext) {
    const form = useForm({ defaultValues: readAppearance(context.store.snapshot()) });
    const saved = ref("");
    const message = computed(() => context.locked.value ? "Editing resumes after combat." : saved.value);

    function change(patch: Partial<Appearance>) {
        const applied = context.commands.appearance(patch);
        if (applied.ok) form.setValues(patch);
        saved.value = applied.ok ? "Changes saved" : applied.reason;
    }

    const slots = form.register("count");
    const size = form.register("size");
    const opacity = form.register("opacity");
    const vertical = form.register("vertical");
    const reduceMotion = form.register("reducedMotion");

    function setting(label: string, value: ReadonlyRef<number>, min: number, max: number, suffix: string,
        write: (this: void, value: number) => void) {
        return (
            <div className={styles.setting}>
                <span className={styles.settingLabel} value={label} />
                <input type="range" hideLabel width={240} height={20} min={min} max={max} step={1} label={label}
                    value={value} disabled={context.locked} onChange={write} />
                <span className={styles.settingValue} value={computed(() => String(value.value) + suffix)} />
            </div>
        );
    }

    return shell(context, (
        <div className={styles.appearance}>
            {setting("Slots", slots.value, 1, 10, "", count => change({ count }))}
            {setting("Icon size", size.value, 26, 54, "", size => change({ size }))}
            {setting("Opacity", opacity.value, 30, 100, "%", opacity => change({ opacity }))}
            <div className={styles.setting}>
                <span className={styles.settingLabel}>Orientation</span>
                <Control width={109} label="Horizontal" checked={computed(() => !vertical.value.value)}
                    disabled={context.locked} onClick={() => change({ vertical: false })} />
                <Control width={109} label="Vertical" checked={vertical.value}
                    disabled={context.locked} onClick={() => change({ vertical: true })} />
            </div>
            <div className={styles.setting}>
                <span className={styles.settingLabel}>Reduce motion</span>
                <Control width={68} checked={reduceMotion.value} disabled={context.locked} accessibleLabel="Reduce motion"
                    label={computed(() => reduceMotion.value.value ? "On" : "Off")}
                    onClick={() => change({ reducedMotion: !reduceMotion.value.value })} />
            </div>
            <div className={styles.footer}>
                <span className={styles.feedback} value={message} />
                <Control width={72} label="Reset" disabled={context.locked} onClick={() => {
                    const result = context.commands.reset();
                    if (result.ok) form.setValues(appearanceDefaults());
                    saved.value = result.ok ? "Appearance reset" : result.reason;
                }} />
            </div>
        </div>
    ));
}

const pages = createRouter({
    pages: { "./actions/page.tsx": { default: actionsPage }, "./appearance/page.tsx": { default: appearancePage } },
    layouts: {},
    paths: ["/actions", "/appearance"] as const,
});

export function createEditor(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore,
    commands: BarCommands): Result<Editor> {
    if (!pages.ok) return pages;
    const router = pages.value;
    const locked = ref(!canEdit());
    const refreshCombat = () => { locked.value = !canEdit(); };
    const lockedEvent = events.on(scope, "PLAYER_REGEN_DISABLED", refreshCombat);
    if (!lockedEvent.ok) return lockedEvent;
    const unlockedEvent = events.on(scope, "PLAYER_REGEN_ENABLED", refreshCombat);
    if (!unlockedEvent.ok) return unlockedEvent;

    const host = createFrame("Frame", undefined, api.UIParent);
    host.SetFrameStrata("DIALOG");
    host.SetSize(width, height);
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
            { scope: viewScope, store, events, commands, locked, path, navigate, close })!, {
            cssFlow: true, initialLayout: "sync", rangeSkin, reduceMotion: () => store.field("reducedMotion").value,
        });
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
