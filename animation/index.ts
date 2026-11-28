export { finalAlpha, planAnimation, stepKind } from "./spec";
export type { AlphaStep, AnchorPoint, AnimationPlan, AnimationSpec, AnimationStep, Ease, FlipBook, FlipBookStep, MoveStep, Origin, PlannedStep,
    Range, RegionAnimation, RegionStep, RotateStep, ScaleStep, ScaleValue, StepKind, StepPosition, TextureStep } from "./spec";
export { cycleAnimation, scaleFactors } from "./cycle";
export type { AnimationCycle, CycleKey } from "./cycle";
export { easeFromSmoothing, easeProgress, nativeSmoothing } from "./ease";
export type { NativeSmoothing } from "./ease";
import * as presets from "./presets";
export { presets };
export type { AttentionOptions, BeaconOptions, BreatheOptions, BurstOptions, DriftOptions, EnterOptions, ExitOptions, FadeOptions, FlashOptions,
    FloatOptions, GlimmerOptions, HeartbeatOptions, HopOptions, PopOptions, PulseOptions, RippleOptions, ShakeOptions, Side, SlideOptions,
    SpinOptions } from "./presets";
export { createColorTransitions, type ColorTransitionOptions, type ColorTransitions } from "./color-transition";
export { configureAnimations, isReducedMotion, type AnimationDefaults, type MotionMode } from "./motion-policy";
export { useSlide, type SlideValueOptions } from "./slide";
export { useStaggeredReveal, type StaggeredReveal, type StaggeredRevealOptions } from "./staggered-reveal";
export { useSpring, type SpringOptions } from "./spring";
