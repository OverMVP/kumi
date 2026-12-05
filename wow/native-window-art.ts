import type { OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Failure, type Result } from "../src/result";
import { asTexture, canAccessRegion } from "./frame-access";
import type { Frame, Texture } from "./frames";
import { reveal } from "./native";
import { protect } from "./protect";

/** Match documented native atlas art, including templates with no parentKey for the texture. */
export function visitNativeTextureAtlases(this: void, root: Frame, atlases: readonly string[],
    visit: (this: void, texture: Texture) => Failure | void, directChildren = false): Result<void> {
    function scan(this: void, frame: Frame): Failure | undefined {
        if (!canAccessRegion(frame)) return;
        for (const raw of [...frame.GetRegions()]) {
            const texture = asTexture(raw);
            if (texture === undefined) continue;
            const atlas = reveal(texture.GetAtlas());
            if (typeof atlas !== "string" || !(atlases as OwnedReadonlyArray<string>).includes(atlas)) continue;
            const failure = visit(texture);
            if (failure !== undefined) return failure;
        }
    }

    const walked = protect(() => {
        if (!canAccessRegion(root)) return;
        const failure = scan(root);
        if (failure !== undefined || !directChildren) return failure;
        for (const candidate of [...root.GetChildren()]) {
            const child = reveal(candidate) as Frame | undefined;
            if (child === undefined) continue;
            const childFailure = scan(child);
            if (childFailure !== undefined) return childFailure;
        }
    });
    return walked.ok ? walked.value ?? ok(undefined) : walked;
}
