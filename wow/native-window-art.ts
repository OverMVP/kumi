import type { OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Failure, type Result } from "../src/result";
import { asTexture, canAccessRegion } from "./frame-access";
import type { FontString, Frame, Region, Texture } from "./frames";
import { isSecret, reveal } from "./native";
import { protect } from "./protect";

/** Visit readable FontStrings owned directly by a native frame, including anonymous regions. */
export function visitNativeFontStrings(this: void, frame: Frame,
    visit: (this: void, label: FontString) => Failure | void): Result<boolean> {
    const walked = protect(() => {
        if (!canAccessRegion(frame)) return ok(false);
        for (const raw of [...frame.GetRegions()]) {
            const label = reveal(raw);
            if (!canAccessRegion(label)) return ok(false);
            const isText = reveal(label.IsObjectType("FontString"));
            if (isText === undefined) return ok(false);
            if (!isText) continue;
            const failure = visit(label as FontString);
            if (failure !== undefined) return failure;
        }
        return ok(true);
    });
    return walked.ok ? walked.value : walked;
}

/** Match the current parent of a shared native region. An unreadable owner returns undefined. */
export function inspectNativeRegionChildOf(this: void, region: Region, owner: Frame): boolean | undefined {
    const matches = protect(() => {
        if (!canAccessRegion(region) || !canAccessRegion(owner)) return;
        const parent = region.GetParent();
        if (!isSecret(parent)) return reveal(parent) === owner;
    });
    if (matches.ok) return matches.value;
}

function visitTextureArt(root: Frame, matches: (this: void, texture: Texture) => boolean,
    visit: (this: void, texture: Texture) => Failure | void, directChildren: boolean): Result<void> {
    function scan(this: void, frame: Frame): Failure | undefined {
        if (!canAccessRegion(frame)) return;
        for (const raw of [...frame.GetRegions()]) {
            const texture = asTexture(raw);
            if (texture === undefined || !matches(texture)) continue;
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

/** Match documented native atlas art, including templates with no parentKey for the texture. */
export function visitNativeTextureAtlases(this: void, root: Frame, atlases: readonly string[],
    visit: (this: void, texture: Texture) => Failure | void, directChildren = false): Result<void> {
    return visitTextureArt(root, texture => {
        const atlas = reveal(texture.GetAtlas());
        return typeof atlas === "string" && (atlases as OwnedReadonlyArray<string>).includes(atlas);
    }, visit, directChildren);
}

type NativeTextureLayer = ReturnType<Texture["GetDrawLayer"]>[0];

/** Visit the frame's own accessible textures on the requested draw layers, including anonymous regions. */
export function visitNativeTextureLayers(this: void, root: Frame, layers: readonly NativeTextureLayer[],
    visit: (this: void, texture: Texture) => Failure | void): Result<void> {
    return visitTextureArt(root, texture => {
        const [rawLayer] = texture.GetDrawLayer();
        const layer = reveal(rawLayer);
        return layer !== undefined && (layers as OwnedReadonlyArray<NativeTextureLayer>).includes(layer);
    }, visit, false);
}

function fileKey(path: string) {
    const key = path.toLowerCase().split("/").join("\\");
    return key.endsWith(".blp") || key.endsWith(".tga") ? key.slice(0, -4) : key;
}

/** Match full, readable texture file paths on the frame and optionally its immediate children. */
export function visitNativeTextureFile(this: void, root: Frame, path: string,
    visit: (this: void, texture: Texture) => Failure | void, directChildren = false): Result<void> {
    const key = fileKey(path);
    return visitTextureArt(root, texture => {
        if (typeof reveal(texture.GetTextureFilePath) !== "function" || reveal(texture.GetAtlas()) !== undefined) return false;
        const file = reveal(texture.GetTextureFilePath());
        return typeof file === "string" && fileKey(file) === key;
    }, visit, directChildren);
}
