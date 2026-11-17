import { createElement, createRuntime, type Cancel, type Failure } from "@kumi/core";
import { ref } from "@kumi/state";
import { api, clock, mountNative, protect } from "@kumi/wow";
import { Counter } from "../Counter";

function reportError(failure: Failure) {
    api.geterrorhandler()(failure.reason);
}

const runtime = createRuntime(clock, reportError, protect);
const limit = ref(5);
let dispose: Cancel | undefined;

const mounted = mountNative(api.UIParent, runtime, () => (
    <Counter limit={limit} onClose={() => dispose?.()} />
));

if (mounted.ok) dispose = mounted.value.dispose;
else reportError(mounted);
