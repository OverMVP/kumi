import type {
    Cooldown, FrameAPIModelSceneFrame, GameTooltip, LuaMultiReturn, MinimapFrameAPI, SecretValue, SimpleAnimAPI, SimpleAnimAlphaAPI, SimpleAnimFlipBookAPI, SimpleAnimGroupAPI, SimpleAnimRotationAPI, SimpleAnimScaleAPI,
    SimpleAnimTranslationAPI, SimpleButton, SimpleCheckbox, SimpleEditBox, SimpleFontString, SimpleFrame, SimpleHTML, SimpleMessageFrame,
    SimpleLine, SimpleMaskTexture, SimpleModel, SimpleObject, SimpleRegion, SimpleScriptRegionAPI, SimpleScriptRegionResizingAPI, SimpleScrollFrame, SimpleSlider,
    SimpleStatusBar, SimpleTexture,
} from "@kumi/wow-generated";
import { luaString } from "./lua-string";
import { weakKeys } from "./lua-table";
import { api, reveal } from "./native";

export type CommonScripts = {
    OnShow: [];
    OnHide: [];
    OnEnter: [motion: boolean];
    OnLeave: [motion: boolean];
    OnUpdate: [elapsed: number];
    OnSizeChanged: [width: number, height: number];
    OnMouseDown: [button: string];
    OnMouseUp: [button: string];
    OnMouseWheel: [delta: number];
    OnKeyDown: [key: string];
    OnKeyUp: [key: string];
    OnDragStart: [button: string];
    OnDragStop: [];
    OnAttributeChanged: [name: string, value: unknown];
};

type ButtonScripts = CommonScripts & {
    OnEnable: [];
    OnDisable: [];
    OnClick: [button: string, down: boolean];
    PreClick: [button: string, down: boolean];
    PostClick: [button: string, down: boolean];
    OnDoubleClick: [button: string];
};

export type EditBoxScripts = CommonScripts & {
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
    FlipBook: SimpleAnimFlipBookAPI;
    Rotation: SimpleAnimRotationAPI;
    Scale: SimpleAnimScaleAPI;
    Translation: SimpleAnimTranslationAPI;
};
/** A native animation of one kind, as `AnimationGroup.CreateAnimation(kind)` returns it. */
export type NativeAnimationOf<K extends keyof AnimationTypes> = SimpleAnimAPI & AnimationTypes[K];
export type NativeAnimationKind = keyof AnimationTypes;
export type AnimationGroup = Omit<SimpleAnimGroupAPI, "CreateAnimation"> & {
    CreateAnimation<K extends keyof AnimationTypes>(this: object, kind: K, name?: string, template?: string):
        SimpleAnimAPI & AnimationTypes[K];
    CreateAnimation(this: object, kind?: string, name?: string, template?: string): SimpleAnimAPI;
};
interface AnchoredRegion {
    SetPoint(this: object, point: Point, x: number, y: number): void;
    SetPoint(this: object, point: Point, relativeTo?: FrameParent | string, relativePoint?: Point, x?: number, y?: number): void;
}
type LayeredRegion = AnchoredRegion
    & Pick<SimpleScriptRegionAPI, "GetHeight" | "GetSize" | "GetWidth" | "Hide" | "IsShown" | "IsVisible" | "SetShown" | "Show">
    & Pick<SimpleScriptRegionResizingAPI, "ClearAllPoints" | "GetNumPoints" | "GetPoint" | "SetAllPoints" | "SetHeight" | "SetSize" | "SetWidth">;
type NativeColorChannel = number | SecretValue<number>;
export type FontString = Omit<SimpleFontString, "SetText" | "SetTextColor"> & LayeredRegion & {
    SetTextColor(this: object, r: NativeColorChannel, g: NativeColorChannel, b: NativeColorChannel, alpha?: NativeColorChannel): void;
    SetText(this: object, text?: string | SecretValue<string>): void;
    /** Font strings are animatable regions; the generated interfaces leave this out. */
    CreateAnimationGroup(this: object, name?: string, template?: string): AnimationGroup;
};
interface TextureAsset {
    SetTexture(this: object, asset?: string | number, wrapX?: string, wrapY?: string, filter?: string): boolean;
    SetTexCoord(this: object, left: number, right: number, bottom: number, top: number): void;
    SetTexCoord(this: object, ulX: number, ulY: number, llX: number, llY: number, urX: number, urY: number, lrX: number, lrY: number): void;
}
export type Texture = Omit<SimpleTexture, "CreateAnimationGroup" | "SetVertexColor" | keyof TextureAsset> & LayeredRegion & TextureAsset & {
    SetVertexColor(this: object, r: NativeColorChannel, g: NativeColorChannel, b: NativeColorChannel, alpha?: NativeColorChannel): void;
    CreateAnimationGroup(this: object, name?: string, template?: string): AnimationGroup;
};
export type MaskTexture = Omit<SimpleMaskTexture, keyof TextureAsset> & LayeredRegion & TextureAsset;
export type Region = SimpleRegion;
type ButtonTextureGetter = "GetNormalTexture" | "GetPushedTexture" | "GetHighlightTexture" | "GetDisabledTexture";
type NativeButton = Omit<SimpleButton, ButtonTextureGetter> & {
    [Key in ButtonTextureGetter]: (this: object) => Texture | undefined;
};
type MenuDescription = {
    CreateRadio(this: object, label: string, isSelected: (this: void) => boolean, select: (this: void) => void): void;
};
type DropdownButton = NativeButton & {
    SetDefaultText(this: object, text: string): void;
    SetupMenu(this: object, generate: (this: void, owner: FrameParent, menu: MenuDescription) => void): void;
    GenerateMenu(this: object): void;
};
type Line = SimpleLine & Pick<LayeredRegion, "Hide" | "Show" | "SetShown" | "IsShown" | "IsVisible">;
type PlayerModel = SimpleModel & {
    SetUnit(this: object, unit: string): void;
    SetAnimation(this: object, animation: number): void;
    SetDisplayInfo(this: object, displayId: number): void;
};
type Tooltip = Omit<GameTooltip, "SetText"> & {
    SetOwner(this: object, owner: FrameParent, anchor: string, x?: number, y?: number): void;
    IsOwned(this: object, owner: FrameParent): boolean;
    SetItemByID?(this: object, itemId: number): void;
    SetText(this: object, text: string | SecretValue<string>, r?: number, g?: number, b?: number,
        alpha?: number | SecretValue<number>, wrap?: boolean | SecretValue<boolean>): void;
};
type NativeStatusBar = Omit<SimpleStatusBar, "SetValue" | "SetMinMaxValues" | "GetStatusBarTexture"> & {
    GetStatusBarTexture(this: object): Texture | undefined;
    SetValue(this: object, value: number | SecretValue<number>, interpolation?: Parameters<SimpleStatusBar["SetValue"]>[1]): void;
    SetMinMaxValues(this: object, minValue: number | SecretValue<number>, maxValue: number | SecretValue<number>,
        interpolation?: Parameters<SimpleStatusBar["SetMinMaxValues"]>[2]): void;
};
type ScriptHandler<Frame, Args extends unknown[]> = {
    callback(this: void, frame: Frame, ...args: Args): void;
}["callback"];

type NativeFrame<T, Scripts extends { [K in keyof Scripts]: unknown[] }> =
    Omit<T, "SetPoint" | "SetParent" | "SetScript" | "GetScript" | "HookScript" | "HasScript" | "RegisterEvent" | "RegisterUnitEvent"
        | "CreateAnimationGroup" | "CreateTexture" | "CreateFontString" | "CreateMaskTexture" | "CreateLine"> & {
        CreateAnimationGroup(this: object, name?: string, template?: string): AnimationGroup;
        CreateTexture(this: object, name?: string, layer?: Parameters<SimpleFrame["CreateTexture"]>[1],
            template?: string, subLevel?: number): Texture;
        CreateFontString(this: object, name?: string, layer?: Parameters<SimpleFrame["CreateFontString"]>[1],
            template?: string, subLevel?: number): FontString;
        CreateMaskTexture(this: object, name?: string, layer?: Parameters<SimpleFrame["CreateMaskTexture"]>[1],
            template?: string, subLevel?: number): MaskTexture;
        CreateLine(this: object, name?: string, layer?: Parameters<SimpleFrame["CreateLine"]>[1],
            template?: string, subLevel?: number): Line;
        SetPoint(this: NativeFrame<T, Scripts>, point: Point, x: number, y: number): void;
        SetPoint(this: NativeFrame<T, Scripts>, point: Point, relativeTo?: FrameParent | string,
            relativePoint?: Point, x?: number, y?: number): void;
        SetParent(this: object, parent?: FrameParent): void;
        SetScript<K extends keyof Scripts>(this: NativeFrame<T, Scripts>, script: K,
            handler?: (this: void, frame: NativeFrame<T, Scripts>, ...args: Scripts[K]) => void): void;
        GetScript<K extends keyof Scripts>(this: object, script: K):
            ScriptHandler<NativeFrame<T, Scripts>, Scripts[K]> | undefined;
        HookScript<K extends keyof Scripts>(this: NativeFrame<T, Scripts>, script: K,
            handler: (this: void, frame: NativeFrame<T, Scripts>, ...args: Scripts[K]) => void): void;
        HasScript<K extends keyof Scripts>(this: NativeFrame<T, Scripts>, script: K): boolean;
    };

export interface FrameMap {
    Frame: NativeFrame<SimpleFrame, CommonScripts>;
    Button: NativeFrame<NativeButton, ButtonScripts>;
    ItemButton: NativeFrame<NativeButton, ButtonScripts>;
    CheckButton: NativeFrame<SimpleCheckbox, ButtonScripts>;
    DropdownButton: NativeFrame<DropdownButton, ButtonScripts>;
    EditBox: NativeFrame<SimpleEditBox, EditBoxScripts>;
    Slider: NativeFrame<SimpleSlider, CommonScripts & { OnValueChanged: [value: number, userInput: boolean] }>;
    StatusBar: NativeFrame<NativeStatusBar, CommonScripts & { OnValueChanged: [value: number | SecretValue<number>] }>;
    ScrollFrame: Omit<NativeFrame<SimpleScrollFrame, ScrollScripts>, "SetScrollChild"> & {
        SetScrollChild(this: object, child: FrameParent): void;
    };
    MessageFrame: NativeFrame<SimpleMessageFrame, CommonScripts>;
    Model: NativeFrame<SimpleModel, CommonScripts>;
    PlayerModel: NativeFrame<PlayerModel, CommonScripts>;
    SimpleHTML: NativeFrame<SimpleHTML, CommonScripts>;
    Cooldown: NativeFrame<Cooldown, CommonScripts & { OnCooldownDone: [] }>;
    GameTooltip: NativeFrame<Tooltip, CommonScripts>;
}

export type Frame = FrameMap["Frame"];
export type Button = FrameMap["Button"];
export type MinimapFrame = Frame & MinimapFrameAPI;
export type StatusBar = FrameMap["StatusBar"];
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

type BackdropColorChannel = number | SecretValue<number>;
type BackdropColor = LuaMultiReturn<[] | [BackdropColorChannel, BackdropColorChannel, BackdropColorChannel, BackdropColorChannel]>;

/** Methods provided by Blizzard's BackdropTemplate mixin. */
export type BackdropFrame<T extends FrameType = "Frame"> = FrameMap[T] & {
    SetBackdrop(this: object, info?: BackdropInfo): void;
    GetBackdrop(this: object): BackdropInfo | undefined;
    GetBackdropColor(this: object): BackdropColor;
    GetBackdropBorderColor(this: object): BackdropColor;
    SetBackdropColor(this: object, red: number, green: number, blue: number, alpha?: number): void;
    SetBackdropBorderColor(this: object, red: number, green: number, blue: number, alpha?: number): void;
};

/** For adapters that restore event subscriptions on a Blizzard-owned frame. */
export type FrameEventRegistration = Pick<SimpleFrame, "RegisterEvent" | "UnregisterEvent" | "IsEventRegistered">;

declare function CreateFrame(this: void, kind: "ModelScene", name: undefined, parent: FrameParent,
    template: "PanningModelSceneMixinTemplate"): Frame & FrameAPIModelSceneFrame;
declare function CreateFrame<T extends FrameType>(
    this: void, kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T];

declare function rawget(this: void, table: object, key: object): true | undefined;
declare function rawset(this: void, table: object, key: object, value: true): void;

/** @internal Keep the required script mixins separate from generic JSX frame types. */
export function createDressingSceneFrame(this: void, parent: FrameParent) {
    return CreateFrame("ModelScene", undefined, parent, "PanningModelSceneMixinTemplate");
}

const secureStateFrames = weakKeys({});

export function createdWithSecureStateHandler(this: void, frame: object): boolean {
    return rawget(secureStateFrames, frame) === true;
}

const smoothInterpolation = api.Enum?.StatusBarInterpolation?.ExponentialEaseOut;

export function smoothStatusBarValue(this: void, bar: Pick<StatusBar, "SetValue">, value: Parameters<StatusBar["SetValue"]>[0]): void {
    if (smoothInterpolation === undefined) bar.SetValue(value);
    else bar.SetValue(value, smoothInterpolation);
}

export function createFrame<T extends FrameType>(
    kind: T, name: string | undefined, parent: FrameParent | undefined, template: "BackdropTemplate", id?: number,
): BackdropFrame<T>;
export function createFrame<T extends FrameType>(
    kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T];
export function createFrame<T extends FrameType>(
    kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T] {
    const frame = CreateFrame(kind, name, parent, template, id);
    const inherited = reveal(template);
    if (inherited !== undefined && luaString.match("," + inherited + ",", ",%s*SecureHandlerStateTemplate%s*,") !== undefined) {
        rawset(secureStateFrames, frame, true);
    }
    return frame;
}
