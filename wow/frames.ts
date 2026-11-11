import type {
    Cooldown, GameTooltip, SimpleButton, SimpleCheckbox, SimpleEditBox, SimpleFrame, SimpleHTML, SimpleMessageFrame,
    SimpleModel, SimpleObject, SimpleScrollFrame, SimpleSlider, SimpleStatusBar,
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

type NativeFrame<T, Scripts extends { [K in keyof Scripts]: unknown[] }> =
    Omit<T, "SetPoint" | "SetScript" | "GetScript" | "HookScript" | "HasScript" | "RegisterEvent" | "RegisterUnitEvent"> & {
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
    GameTooltip: NativeFrame<GameTooltip, CommonScripts>;
}

export type FrameType = keyof FrameMap;
export type FrameParent = Pick<SimpleObject, "GetObjectType">;

declare function CreateFrame<T extends FrameType>(
    this: void, kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T];

export function createFrame<T extends FrameType>(
    kind: T, name?: string, parent?: FrameParent, template?: string, id?: number,
): FrameMap[T] {
    return CreateFrame(kind, name, parent, template, id);
}
