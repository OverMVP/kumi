import type {
    Cooldown, GameTooltip, SimpleAnimAPI, SimpleAnimAlphaAPI, SimpleAnimGroupAPI, SimpleAnimScaleAPI,
    SimpleAnimTranslationAPI, SimpleButton, SimpleCheckbox, SimpleEditBox, SimpleFontString, SimpleFrame, SimpleHTML, SimpleMessageFrame,
    SimpleModel, SimpleObject, SimpleScriptRegionAPI, SimpleScriptRegionResizingAPI, SimpleScrollFrame, SimpleSlider,
    SimpleStatusBar, SimpleTexture,
} from "@kumi/wow-generated";

type CommonScripts = {
    OnShow: [];
    OnHide: [];
    OnEnter: [motion: boolean];
    OnLeave: [motion: boolean];
    OnUpdate: [elapsed: number];
    OnSizeChanged: [width: number, height: number];
    OnMouseDown: [button: string];
    OnMouseUp: [button: string];
    OnMouseWheel: [delta: number];
    OnDragStart: [button: string];
    OnDragStop: [];
};

type ButtonScripts = CommonScripts & {
    OnClick: [button: string, down: boolean];
    PreClick: [button: string, down: boolean];
    PostClick: [button: string, down: boolean];
    OnDoubleClick: [button: string];
};

type EditBoxScripts = CommonScripts & {
    OnTextChanged: [userInput: boolean];
    OnEnterPressed: [];
    OnEscapePressed: [];
    OnEditFocusGained: [];
    OnEditFocusLost: [];
};

type ScrollScripts = CommonScripts & {
    OnVerticalScroll: [offset: number];
    OnHorizontalScroll: [offset: number];
    OnScrollRangeChanged: [horizontal: number, vertical: number];
};

type Point = "TOP" | "BOTTOM" | "LEFT" | "RIGHT" | "CENTER" | "TOPLEFT" | "TOPRIGHT" | "BOTTOMLEFT" | "BOTTOMRIGHT";

type AnimationTypes = {
    Alpha: SimpleAnimAlphaAPI;
    Scale: SimpleAnimScaleAPI;
    Translation: SimpleAnimTranslationAPI;
};
type AnimationGroup = Omit<SimpleAnimGroupAPI, "CreateAnimation"> & {
    CreateAnimation<K extends keyof AnimationTypes>(this: object, kind: K, name?: string, template?: string):
        SimpleAnimAPI & AnimationTypes[K];
    CreateAnimation(this: object, kind?: string, name?: string, template?: string): SimpleAnimAPI;
};
interface AnchoredRegion {
    SetPoint(this: object, point: Point, x: number, y: number): void;
    SetPoint(this: object, point: Point, relativeTo?: FrameParent | string, relativePoint?: Point, x?: number, y?: number): void;
}
type LayeredRegion = AnchoredRegion
    & Pick<SimpleScriptRegionAPI, "GetHeight" | "GetWidth" | "Hide" | "IsShown" | "IsVisible" | "SetShown" | "Show">
    & Pick<SimpleScriptRegionResizingAPI, "ClearAllPoints" | "SetHeight" | "SetSize" | "SetWidth">;
type FontString = SimpleFontString & LayeredRegion;
type Texture = Omit<SimpleTexture, "SetTexture"> & LayeredRegion & {
    SetTexture(this: object, asset?: string | number, wrapX?: string, wrapY?: string, filter?: string): boolean;
};
type Tooltip = GameTooltip & {
    IsOwned(this: object, owner: FrameParent): boolean;
    SetItemByID?(this: object, itemId: number): void;
};

type NativeFrame<T, Scripts extends { [K in keyof Scripts]: unknown[] }> =
    Omit<T, "SetPoint" | "SetScript" | "GetScript" | "HookScript" | "HasScript" | "RegisterEvent" | "RegisterUnitEvent"
        | "CreateAnimationGroup" | "CreateTexture" | "CreateFontString"> & {
        CreateAnimationGroup(this: object, name?: string, template?: string): AnimationGroup;
        CreateTexture(this: object, name?: string, layer?: Parameters<SimpleFrame["CreateTexture"]>[1],
            template?: string, subLevel?: number): Texture;
        CreateFontString(this: object, name?: string, layer?: Parameters<SimpleFrame["CreateFontString"]>[1],
            template?: string): FontString;
        SetPoint(this: NativeFrame<T, Scripts>, point: Point, x: number, y: number): void;
        SetPoint(this: NativeFrame<T, Scripts>, point: Point, relativeTo?: FrameParent | string,
            relativePoint?: Point, x?: number, y?: number): void;
        SetScript<K extends keyof Scripts>(this: NativeFrame<T, Scripts>, script: K,
            handler?: (this: void, frame: NativeFrame<T, Scripts>, ...args: Scripts[K]) => void): void;
        HookScript<K extends keyof Scripts>(this: NativeFrame<T, Scripts>, script: K,
            handler: (this: void, frame: NativeFrame<T, Scripts>, ...args: Scripts[K]) => void): void;
        HasScript<K extends keyof Scripts>(this: NativeFrame<T, Scripts>, script: K): boolean;
    };

export interface FrameMap {
    Frame: NativeFrame<SimpleFrame, CommonScripts>;
    Button: NativeFrame<SimpleButton, ButtonScripts>;
    CheckButton: NativeFrame<SimpleCheckbox, ButtonScripts>;
    EditBox: NativeFrame<SimpleEditBox, EditBoxScripts>;
    Slider: NativeFrame<SimpleSlider, CommonScripts & { OnValueChanged: [value: number, userInput: boolean] }>;
    StatusBar: NativeFrame<SimpleStatusBar, CommonScripts & { OnValueChanged: [value: number] }>;
    ScrollFrame: NativeFrame<SimpleScrollFrame, ScrollScripts>;
    MessageFrame: NativeFrame<SimpleMessageFrame, CommonScripts>;
    Model: NativeFrame<SimpleModel, CommonScripts>;
    SimpleHTML: NativeFrame<SimpleHTML, CommonScripts>;
    Cooldown: NativeFrame<Cooldown, CommonScripts & { OnCooldownDone: [] }>;
    GameTooltip: NativeFrame<Tooltip, CommonScripts>;
}

export type FrameType = keyof FrameMap;
export type FrameParent = Pick<SimpleObject, "GetObjectType">;

export interface BackdropInfo {
    bgFile?: string | number;
    edgeFile?: string | number;
    edgeSize?: number;
    tile?: boolean;
    tileEdge?: boolean;
    tileSize?: number;
    insets?: { left?: number; right?: number; top?: number; bottom?: number };
}

/** Methods provided by Blizzard's BackdropTemplate mixin. */
export type BackdropFrame<T extends FrameType = "Frame"> = FrameMap[T] & {
    SetBackdrop(this: object, info?: BackdropInfo): void;
    GetBackdrop(this: object): BackdropInfo | undefined;
    SetBackdropColor(this: object, red: number, green: number, blue: number, alpha?: number): void;
    SetBackdropBorderColor(this: object, red: number, green: number, blue: number, alpha?: number): void;
};

declare function CreateFrame<T extends FrameType>(
    this: void, kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T];

export function createFrame<T extends FrameType>(
    kind: T, name: string | undefined, parent: FrameParent | undefined, template: "BackdropTemplate", id?: number,
): BackdropFrame<T>;
export function createFrame<T extends FrameType>(
    kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T];
export function createFrame<T extends FrameType>(
    kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T] {
    return CreateFrame(kind, name, parent, template, id);
}
