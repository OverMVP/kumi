import type { FrameAPIModelSceneFrameActor, FrameAPIModelSceneFrameActorBase, LuaMultiReturn } from "@kumi/wow-generated";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canWriteRegion, isCombatLocked, isUnprotectedRegion } from "./frame-access";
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

/** A reusable, addon-owned player scene. The caller owns its lifetime and supplies immutable outfits. */
export interface DressingScene {
    /** Move to a new unprotected host without rebuilding the camera or the player. */
    attach(this: void, parent: Frame): Result<void>;
    /** Start from the player's current appearance. A failed preview restores the last accepted outfit. */
    apply(this: void, pieces: readonly DressingPiece[]): Result<DressingOutcome>;
    /** Apply steps in the same direction as the native mouse wheel. */
    zoom(this: void, steps: number): Result<void>;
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

function cameraView(scene: Scene, camera: Camera) {
    const [x, y, z] = camera.GetTarget();
    const zoom = camera.GetZoomPercent();
    const yaw = camera.GetYaw();
    const pitch = camera.GetPitch();
    if (isSecret(x) || isSecret(y) || isSecret(z) || isSecret(zoom) || isSecret(yaw) || isSecret(pitch)) return;
    return (height?: number) => {
        camera.SetTarget(x, y, z);
        camera.SetYaw(yaw);
        camera.SetPitch(pitch);
        camera.SetZoomPercent(zoom);
        if (height === undefined) return;
        // The dressing scene uses a race-specific camera spline. Offset its native
        // close-up target rather than applying a fixed world-space camera height.
        const [, , center] = camera.GetDerivedTarget();
        const actor = reveal(scene.GetPlayerActor());
        if (!actor || isSecret(center)) return;
        const [, , feet] = actor.GetPosition();
        if (isSecret(feet)) return;
        const target = center + (center - feet) * (2 * Math.max(0, Math.min(1, height)) - 1);
        camera.SetZoomPercent(zoom * 0.4);
        const [, , close] = camera.GetDerivedTarget();
        if (isSecret(close)) camera.SetZoomPercent(zoom);
        else camera.SetTarget(x, y, z + target - close);
    };
}

function controller(scene: Scene, initial: Actor, focus: (height?: number) => void): DressingScene {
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
        if (disposed || isCombatLocked() || !isUnprotectedRegion(parent) || !canWriteRegion(scene)) {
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
            focus();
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
        if (!canWriteRegion(scene)) return;
        release(scene);
    }

    return {
        attach: parent => protectResult(attach, parent),
        apply: pieces => protectResult(apply, pieces),
        zoom: steps => protectWrite(() => {
            if (usable() && !isSecret(steps)) scene.OnMouseWheel(steps);
        }),
        focus: height => protectWrite(() => {
            if (usable() && !isSecret(height)) focus(height);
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

function initialize(scene: Scene, parent: Frame, transition: number, modification: number): Result<DressingScene> {
    scene.Hide();
    scene.SetAllPoints(parent);
    scene.EnableMouse(true);
    scene.EnableMouseWheel(true);
    scene.SetPropagateMouseClicks(false);
    scene.SetPropagateMouseMotion(false);
    scene.TransitionToModelSceneID(playerSceneID, transition, modification, true);
    const actor = configure(scene);
    const camera = reveal(scene.GetActiveCamera());
    const focus = camera && cameraView(scene, camera);
    if (!actor || !focus) return fail("Player actor or camera unavailable");
    const result = controller(scene, actor, focus);
    scene.Show();
    return ok(result);
}

/** Mount the native player fitting scene in an unprotected addon-owned host on demand. */
export function createDressingScene(this: void, parent: Frame): Result<DressingScene> {
    return protectResult(() => {
        const transition = reveal(modelSceneGlobals.CAMERA_TRANSITION_TYPE_IMMEDIATE);
        const modification = reveal(modelSceneGlobals.CAMERA_MODIFICATION_TYPE_DISCARD);
        if (isCombatLocked() || !isUnprotectedRegion(parent) || !api.Enum?.ItemTryOnReason ||
            transition === undefined || modification === undefined) {
            return fail("Dressing scene is not available on this client");
        }
        const scene = createDressingSceneFrame(parent) as Scene;
        if (!isUnprotectedRegion(scene)) return fail("Inaccessible dressing scene");
        const result = protectResult(initialize, scene, parent, transition, modification);
        if (!result.ok) release(scene);
        return result;
    });
}
