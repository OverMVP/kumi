import type { FrameAPIModelSceneFrameActor, FrameAPIModelSceneFrameActorBase, LuaMultiReturn } from "@kumi/wow-generated";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canWriteRegion, isUnprotectedRegion } from "./frame-access";
import { createDressingSceneFrame, type Frame } from "./frames";
import { api, isSecret, modelSceneGlobals, reveal } from "./native";
import { protectNative, protectResult, protectWrite } from "./protect";
import { reparentFrame } from "./reparent-frame";

/** A visual change to a preview actor. Never changes the player's actual equipment. */
export type DressingPiece = {
    readonly link: string;
    readonly hand?: "MAINHANDSLOT" | "SECONDARYHANDSLOT";
    readonly appearance?: string;
} | { readonly hideSlot: number; readonly link?: undefined };

/** A client response to applying a single outfit, reported by the first unavailable piece. */
export type DressingOutcome = "ready" | "pending" | "wrongRace" | "rejected";

export interface DressingFraming {
    /** Relative size of the full-length view, from 0.5 to 1. */
    readonly fullLengthScale?: number;
    /** Positive values lift the actor, in fractions of the feet-to-center distance. */
    readonly lift?: number;
    /** 0 is full length, 1 is the closest supported view. */
    readonly onZoom?: (this: void, amount: number) => void;
}

/** A reusable, addon-owned player scene. The caller owns its lifetime and supplies immutable outfits. */
export interface DressingScene {
    /** Move to a new unprotected host without rebuilding the camera or the player. */
    attach(this: void, parent: Frame): Result<void>;
    /** Start from the player's current appearance. A failed preview restores the last accepted outfit. */
    apply(this: void, pieces: readonly DressingPiece[]): Result<DressingOutcome>;
    /** Apply steps in the same direction as the native mouse wheel. */
    zoom(this: void, steps: number): Result<void>;
    /** Fraction of the current native zoom transition already rendered. Undefined for instant or unsupported zoom. */
    readZoomProgress(this: void): number | undefined;
    /** Focus on a point from feet (0) to head (1), or omit the height to restore the initial view. */
    focus(this: void, height?: number): Result<void>;
    /** End the current drag, hide and forget the last preview. */
    hide(this: void): Result<void>;
    /** Release scene resources when its owner shuts down. */
    dispose(this: void): Result<void>;
}

// Script mixins in Blizzard_SharedXML/ModelSceneMixin.lua and Shared/ModelSceneCameras/OrbitCameraMixin.lua.
type Actor = FrameAPIModelSceneFrameActor & FrameAPIModelSceneFrameActorBase;
interface Camera {
    panningXOffset?: number;
    panningYOffset?: number;
    GetDerivedZoomDistance?(this: object): number;
    GetInterpolatedZoomDistance?(this: object): number;
    GetMaxZoomDistance?(this: object): number;
    SetMaxZoomDistance?(this: object, distance: number): void;
    GetZoomPercent(this: object): number;
    SetZoomPercent(this: object, value: number): void;
    GetTarget(this: object): LuaMultiReturn<[number, number, number]>;
    SetTarget(this: object, x: number, y: number, z: number): void;
    GetDerivedTarget(this: object): LuaMultiReturn<[number, number, number]>;
    GetYaw(this: object): number;
    SetYaw(this: object, value: number): void;
    GetPitch(this: object): number;
    SetPitch(this: object, value: number): void;
}
type Scene = ReturnType<typeof createDressingSceneFrame> & {
    TransitionToModelSceneID(this: object, id: number, transition: number, modification: number, force: boolean): void;
    GetPlayerActor(this: object): Actor | undefined;
    GetActiveCamera(this: object): Camera | undefined;
    OnMouseWheel(this: object, delta: number): void;
    OnMouseUp(this: object, button: string): void;
    ReleaseAllActors(this: object): void;
    ReleaseAllCameras(this: object): void;
};

// Blizzard_UIPanels_Game/Mainline/DressUpFrames.lua uses this scene and the current player form.
const playerSceneID = 596;
const equipped: readonly DressingPiece[] = [];

function configure(scene: Scene) {
    let nativeForm = true;
    if (api.C_PlayerInfo?.GetAlternateFormInfo) {
        const [, alternate] = api.C_PlayerInfo.GetAlternateFormInfo();
        if (isSecret(alternate)) return;
        nativeForm = alternate !== true;
    }
    const init = modelSceneGlobals.SetupPlayerForModelScene;
    if (init) init(scene, undefined, undefined, false, true, false, nativeForm);
    const actor = reveal(scene.GetPlayerActor());
    if (!actor || (!init && !reveal(actor.SetModelByUnit("player", false, true, false, nativeForm)))) return;
    return actor;
}

function dress(actor: Actor, pieces: readonly DressingPiece[]): DressingOutcome {
    actor.Dress();
    const reasons = api.Enum.ItemTryOnReason;
    for (const piece of pieces as OwnedReadonlyArray<DressingPiece>) {
        if (isSecret(piece) || isSecret(piece.link)) return "rejected";
        if (piece.link === undefined) {
            if (isSecret(piece.hideSlot)) return "rejected";
            actor.UndressSlot(piece.hideSlot);
            continue;
        }
        if (isSecret(piece.hand) || isSecret(piece.appearance)) return "rejected";
        let source = piece.link;
        if (piece.appearance !== undefined && piece.appearance !== "" && api.ExtractHyperlinkString) {
            const [, , raw] = api.ExtractHyperlinkString(piece.appearance);
            const visual = reveal(raw);
            if (visual !== undefined && visual !== "") source = visual;
        }
        const reason = reveal(actor.TryOn(source, piece.hand));
        if (reason === undefined) return "rejected";
        if (reason === reasons.DataPending) return "pending";
        if (reason === reasons.WrongRace) return "wrongRace";
        if (reason !== reasons.Success) return "rejected";
    }
    return "ready";
}

function cameraView(scene: Scene, camera: Camera, framing?: DressingFraming) {
    const [x, y, z] = camera.GetTarget();
    let zoom = camera.GetZoomPercent();
    const yaw = camera.GetYaw();
    const pitch = camera.GetPitch();
    if (isSecret(x) || isSecret(y) || isSecret(z) || isSecret(zoom) || isSecret(yaw) || isSecret(pitch)) return;
    const distance = reveal(camera.GetMaxZoomDistance?.());
    if (framing?.fullLengthScale !== undefined && distance !== undefined && distance > 0 && camera.SetMaxZoomDistance) {
        camera.SetMaxZoomDistance(distance / Math.max(0.5, Math.min(1, framing.fullLengthScale)));
        zoom = 1;
    }
    let listener = framing?.onZoom;
    let fromDistance = 0;
    let distanceDelta = 0;
    function progress(this: void) {
        if (distanceDelta === 0) return;
        const distanceNow = reveal(camera.GetInterpolatedZoomDistance?.());
        if (distanceNow === undefined) return;
        return Math.max(0, Math.min(1, (distanceNow - fromDistance) / distanceDelta));
    }
    let offset = 0;
    let closeOffset = 0;
    function update() {
        const current = reveal(camera.GetZoomPercent());
        if (current === undefined || zoom <= 0) return;
        const amount = Math.max(0, Math.min(1, 1 - current / zoom));
        // Blend out the item offset when the wheel returns to the full-length pose.
        const blend = Math.min(1, amount / 0.55);
        if (offset !== 0 || closeOffset !== 0) camera.SetTarget(x, y, z + offset + (closeOffset - offset) * blend);
        // GetZoomPercent changes immediately. OrbitCamera renders the interpolated distance.
        if (listener) {
            const start = reveal(camera.GetInterpolatedZoomDistance?.());
            const end = reveal(camera.GetDerivedZoomDistance?.());
            fromDistance = start ?? 0;
            distanceDelta = start !== undefined && end !== undefined ? end - start : 0;
            listener(amount);
        }
    }
    function focus(height?: number) {
        // OrbitCamera applies mouse pan after the target spline, in viewport pixels.
        if (typeof reveal(camera.panningXOffset) === "number") camera.panningXOffset = 0;
        if (typeof reveal(camera.panningYOffset) === "number") camera.panningYOffset = 0;
        camera.SetTarget(x, y, z);
        camera.SetYaw(yaw);
        camera.SetPitch(pitch);
        camera.SetZoomPercent(zoom);
        offset = 0;
        closeOffset = 0;
        if (height === undefined && (framing?.lift ?? 0) === 0) return update();
        // The dressing scene uses a race-specific camera spline. Offset its native
        // close-up target rather than applying a fixed world-space camera height.
        const [, , center] = camera.GetDerivedTarget();
        const actor = reveal(scene.GetPlayerActor());
        if (!actor || isSecret(center)) return update();
        const [, , feet] = actor.GetPosition();
        if (isSecret(feet)) return update();
        offset = -(framing?.lift ?? 0) * (center - feet);
        if (height === undefined) return update();
        const target = center + (center - feet) * (2 * Math.max(0, Math.min(1, height)) - 1);
        camera.SetZoomPercent(zoom * (framing ? 0.45 : 0.4));
        const [, , close] = camera.GetDerivedTarget();
        if (isSecret(close)) camera.SetZoomPercent(zoom);
        else closeOffset = target - close;
        update();
    }
    let framingActive = true;
    if (framing) {
        focus();
        scene.HookScript("OnMouseWheel", () => {
            if (framingActive && canWriteRegion(scene)) protectNative(update);
        });
    }
    function dispose() {
        framingActive = false;
        listener = undefined;
    }
    return { focus, update, progress, dispose };
}

function controller(scene: Scene, initial: Actor, view: NonNullable<ReturnType<typeof cameraView>>): DressingScene {
    let actor = initial;
    let active = true;
    let disposed = false;
    let previous = equipped;

    function usable() {
        return !disposed && active && canWriteRegion(scene);
    }

    function endDrag() {
        scene.OnMouseUp("LeftButton");
        scene.OnMouseUp("RightButton");
    }

    function attach(parent: Frame) {
        if (disposed || !isUnprotectedRegion(parent) || !canWriteRegion(scene)) {
            return fail("Dressing scene host unavailable");
        }
        const strata = reveal(parent.GetFrameStrata());
        const level = reveal(parent.GetFrameLevel());
        if (strata === undefined || level === undefined) return fail("Dressing scene layers unreadable");
        if (reveal(scene.GetParent()) !== parent) {
            endDrag();
            const moved = reparentFrame(scene, parent);
            if (!moved.ok) return moved;
            scene.ClearAllPoints();
            scene.SetAllPoints(parent);
        }
        // A managed scene must also move down when leaving a fullscreen host.
        if (reveal(scene.GetFrameStrata()) !== strata) scene.SetFrameStrata(strata);
        if (reveal(scene.GetFrameLevel()) !== level + 1) scene.SetFrameLevel(level + 1);
        if (!active) {
            const current = configure(scene);
            if (!current) return fail("Player actor unavailable");
            actor = current;
            view.focus();
        }
        scene.Show();
        active = true;
        return ok(undefined);
    }

    function apply(pieces: readonly DressingPiece[]): Result<DressingOutcome> {
        if (!usable() || isSecret(pieces)) return fail("Dressing scene unavailable");
        const [applied, status] = protectNative(dress, actor, pieces);
        if (applied && status === "ready") {
            previous = pieces;
            return ok(status);
        }
        const [restored, outcome] = protectNative(dress, actor, previous);
        if (!restored || outcome !== "ready") return fail("Cannot restore the previous preview");
        return applied ? ok(status) : fail("Native preview failed");
    }

    function hide() {
        if (!active || disposed) return;
        previous = equipped;
        active = false;
        if (!canWriteRegion(scene)) return;
        scene.Hide();
        endDrag();
    }

    function dispose() {
        if (disposed) return;
        hide();
        disposed = true;
        view.dispose();
        if (!canWriteRegion(scene)) return;
        release(scene);
    }

    return {
        attach: parent => protectResult(attach, parent),
        apply: pieces => protectResult(apply, pieces),
        zoom: steps => protectWrite(() => {
            if (usable() && !isSecret(steps)) {
                scene.OnMouseWheel(steps);
                view.update();
            }
        }),
        readZoomProgress: () => {
            if (!usable()) return;
            const [success, amount] = protectNative(view.progress);
            return success ? amount : undefined;
        },
        focus: height => protectWrite(() => {
            if (usable() && !isSecret(height)) view.focus(height);
        }),
        hide: () => protectWrite(hide),
        dispose: () => protectWrite(dispose),
    };
}

function release(scene: Scene) {
    protectNative(() => scene.Hide());
    protectNative(() => scene.ReleaseAllActors());
    protectNative(() => scene.ReleaseAllCameras());
    protectNative(() => scene.ClearAllPoints());
    protectNative(() => scene.SetParent(undefined));
}

function initialize(scene: Scene, parent: Frame, transition: number, modification: number, framing?: DressingFraming): Result<DressingScene> {
    scene.Hide();
    scene.SetAllPoints(parent);
    // Match Blizzard's store preview when another model scene is visible behind this one.
    scene.SetAllowOverlappedModels?.(true);
    scene.EnableMouse(true);
    scene.EnableMouseWheel(true);
    scene.SetPropagateMouseClicks(false);
    scene.SetPropagateMouseMotion(false);
    scene.TransitionToModelSceneID(playerSceneID, transition, modification, true);
    const actor = configure(scene);
    const camera = reveal(scene.GetActiveCamera());
    const view = camera && cameraView(scene, camera, framing);
    if (!actor || !view) return fail("Player actor or camera unavailable");
    const result = controller(scene, actor, view);
    scene.Show();
    return ok(result);
}

/** Mount the native player fitting scene in an unprotected addon-owned host on demand. */
export function createDressingScene(this: void, parent: Frame, framing?: DressingFraming): Result<DressingScene> {
    return protectResult(() => {
        const transition = reveal(modelSceneGlobals.CAMERA_TRANSITION_TYPE_IMMEDIATE);
        const modification = reveal(modelSceneGlobals.CAMERA_MODIFICATION_TYPE_DISCARD);
        if (!isUnprotectedRegion(parent) || !api.Enum?.ItemTryOnReason ||
            transition === undefined || modification === undefined) {
            return fail("Dressing scene is not available on this client");
        }
        const scene = createDressingSceneFrame(parent) as Scene;
        if (!isUnprotectedRegion(scene)) return fail("Inaccessible dressing scene");
        const result = protectResult(initialize, scene, parent, transition, modification, framing);
        if (!result.ok) release(scene);
        return result;
    });
}
