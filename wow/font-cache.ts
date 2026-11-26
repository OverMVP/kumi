import type { SimpleFont } from "@kumi/wow-generated";
import type { OwnedRecord } from "../src/owned-collections";
import { api } from "./native";

export type FontObject = SimpleFont;
export type FontOutline = boolean | "thin" | "thick" | "none" | "OUTLINE" | "THICKOUTLINE";
type FontPaths<Face extends string> = Readonly<Record<Face, string>>;

export interface FontCacheOptions<Face extends string> {
    namePrefix: string;
    defaultFace: Face;
    readFaces(this: void): FontPaths<Face>;
    readScale(this: void): number;
    minimumSize?: number;
    shadow?: {
        color: readonly [number, number, number, number];
        offset: readonly [number, number];
    };
}

export interface FontCache<Face extends string> {
    get(this: void, size: number, face?: Face, outline?: FontOutline): FontObject;
    refresh(this: void): void;
    revision(this: void): number;
}

type OutlineFlags = "" | "OUTLINE" | "THICKOUTLINE";

interface CachedFont<Face extends string> {
    font: FontObject;
    face: Face;
    size: number;
    flags: OutlineFlags;
}

function outlineFlags(outline: FontOutline | undefined): OutlineFlags {
    if (outline === true || outline === "thin" || outline === "OUTLINE") return "OUTLINE";
    if (outline === "thick" || outline === "THICKOUTLINE") return "THICKOUTLINE";
    return "";
}

function sameFaces<Face extends string>(previous: FontPaths<Face>, next: FontPaths<Face>): boolean {
    const keys = Object.keys(next) as Face[];
    return keys.length === Object.keys(previous).length && keys.every(face => previous[face] === next[face]);
}

export function createFontCache<Face extends string>(this: void, {
    namePrefix, defaultFace, readFaces, readScale, minimumSize = 6, shadow,
}: FontCacheOptions<Face>): FontCache<Face> {
    const entries = new Map<string, CachedFont<Face>>();
    let faces = { ...readFaces() as OwnedRecord<FontPaths<Face>> };
    let scale = readScale();
    let currentRevision = 0;

    function applyFont(entry: CachedFont<Face>, paths: FontPaths<Face>, factor: number): void {
        const height = Math.max(minimumSize, Math.floor(entry.size * factor + 0.5));
        entry.font.SetFont(paths[entry.face], height, entry.flags);
    }

    return {
        get(this: void, size, face = defaultFace, outline) {
            const flags = outlineFlags(outline);
            const key = `${face}:${size}:${flags}`;
            const cached = entries.get(key);
            if (cached) return cached.font;

            const font = api.CreateFont(`${namePrefix}_${entries.size + 1}`);
            const entry = { font, face, size, flags };
            applyFont(entry, faces, scale);
            if (shadow) {
                font.SetShadowColor(...shadow.color);
                font.SetShadowOffset(...shadow.offset);
            }
            entries.set(key, entry);
            return font;
        },
        refresh(this: void) {
            const nextFaces = readFaces();
            const nextScale = readScale();
            if (nextScale === scale && sameFaces(faces, nextFaces)) return;

            const snapshot = { ...nextFaces as OwnedRecord<FontPaths<Face>> };
            for (const entry of entries.values()) applyFont(entry, snapshot, nextScale);
            faces = snapshot;
            scale = nextScale;
            currentRevision += 1;
        },
        revision(this: void) {
            return currentRevision;
        },
    };
}
