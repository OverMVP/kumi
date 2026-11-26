import { createElement, createRuntime } from "@kumi/core";
import { computed, ref } from "@kumi/state";
import { api, clock, mountNative, protect } from "@kumi/wow";

const runtime = createRuntime(clock, failure => api.geterrorhandler()(failure.reason), protect);
const count = ref(0);
const caption = computed(() => String(count.value));
const mounted = mountNative(api.UIParent, runtime, () => (
    <button width={140} height={32} anchor={{ point: "CENTER" }} value={caption} onClick={() => { count.value += 1; }} />
));
if (!mounted.ok) api.geterrorhandler()(mounted.reason);
