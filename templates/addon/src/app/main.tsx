import { createElement, createRuntime } from "@kumi/core";
import { computed, ref } from "@kumi/state";
import { api, clock, mountNative, protect } from "@kumi/wow";

const runtime = createRuntime(clock, failure => api.geterrorhandler()(failure.reason), protect);
const mounted = mountNative(api.UIParent, runtime, () => {
    const count = ref(0);
    const caption = computed(() => String(count.value));
    return <div width={160} height={52} anchor={{ point: "CENTER" }}>
        <button width={140} height={32} anchor={{ point: "CENTER" }} value={caption} onClick={() => { count.value += 1; }} />
    </div>;
});
if (!mounted.ok) api.geterrorhandler()(mounted.reason);
