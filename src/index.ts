/// <reference path="./image-imports.d.ts" />
/// <reference path="./jsx.d.ts" />
export {
    Fragment, Portal, Slot, Transition, createElement, createNode, mergeRefs, type ActionSlot, type Anchor,
    type Binding, type Choice, type ClickEvent, type ColumnCount, type CooldownValue, type CustomElements,
    type Element, type ElementEvents, type ElementKey, type ElementRef, type ElementTooltip,
    type ElementTooltipContent, type FC, type FocusRef, type FocusTarget, type HeadingLevel, type InsideTarget,
    type IntrinsicElements, type IntrinsicKind, type IntrinsicTag, type MediaStyleVariant, type MouseButton,
    type NativeCooldown, type NativeHandle, type NativeHandles, type NativeIntrinsicElements, type NativeKind,
    type NativeStyle, type NativeTag, type PropsWithChildren, type StatusBarValue, type Style,
    type TextureCoordinates, type TextureSource, type TooltipLine, type UIElement, type UINode,
} from "./elements";
export { devBuild } from "./dev-build";
export type { StatePaint, StateStyleVariant, StyleState } from "./style-states";
export { clsx, type ClassNames, type ClassValue, type StyleClass } from "./style-classes";
export type { KumiNode, MountedElementKind, NodeRect, NodeRef } from "./element-node";
export type { NodeQuery, SelectorError } from "./node-selectors";
export { bindValue } from "./bindings";
export { createContext } from "./context";
export * from "./cvars";
export { bindFrameJob, useFrameJob, useNextTick } from "./frame-job";
export { createFrameJob, type FrameLane, type FrameKey, type FrameJob, type FrameStep, type FrameJobOptions,
    type FrameBudget, type ScopedFrameJob, type FrameLimits, type FrameTiming } from "./frame-scheduler";
export * from "./shared-source";
export * from "./preparation-queue";
export * from "./frame-pass";
export * from "./scheduling";
export { solveLayout, type LayoutRect, type LayoutSize, type LayoutStyle } from "./flex-layout";
export {
    Inject, Injectable, Module, ModuleType, moduleInput, moduleScope,
    type Features, type ModuleContext, type ModuleDeclaration,
    type ModuleDefinition, type ModuleInput, type ModuleMetadata, type ModuleOptions, type ModuleReference,
    type ResolveModule,
} from "./module";
export { Extensions, modulePages, type ExtensionComponent, type ModulePage, type ModuleReplacement, type ModuleUi, type ModuleView, type ModuleWindow, type ViewComponent } from "./module-ui";
export { provide, serviceToken, type ResolveProviderInput, type ServiceProvider, type ServiceToken } from "./providers";
export * from "./images";
export { type ListHost, type MountKeyedList } from "./keyed-list";
export { createMediaHooks, type BreakpointTable, type MediaQuery } from "./media-query";
export type { OwnedArray, OwnedLuaArray, OwnedReadonlyArray, OwnedRecord } from "./owned-collections";
export { ownedArray, ownedMap, ownedSet, type OwnedMap, type OwnedReadonlyMap, type OwnedSet } from "./owned-collections";
export {
    isRef, ref, runUntracked, setupRefKind, shallowRef, type BindingState,
    type ComputedEquality, type ComputedOptions, type ComputedRef, type Equality, type ReactiveScope,
    type ReadonlyRef, type Ref, type RefOptions, type SignalRef, type WatchOptions,
} from "./reactivity";
export { computed, onErrorCaptured, currentScope, watch, watchEffect } from "./reactive-scope";
export { installSubscriptions, useActivity, startActivity, type Activity } from "./activity";
export {
    chain, direct, fail, fold, left, type Either, formatFailure, map, ok, pipe, type Failure, type Protect, type Result,
    type Success,
} from "./result";
export { wait } from "./scheduler";
export type { Cancel, Clock, Job, RoutineStep } from "./scheduler";
export type { RuntimeScope as Lifetime } from "./runtime";
export * from "./throttle";
export * from "./theme";
export type { StyleVariables, StyleVariable } from "./style-variables";
export * from "./transition";

// Generated imports also use the historical core alias in existing addon configs.
export { defineModule } from "./module";
export { jsxList, jsxMap } from "./keyed-list";

/** Augment with generated file routes and any additional module page paths. */
export interface RouteRegistry {}
export type RegisteredPath = keyof RouteRegistry extends never ? string
    : Extract<RouteRegistry[keyof RouteRegistry], string>;
