import * as UI from "../src";
import { mountNative, type FrameParent } from "../wow";

interface CounterProps {
    scope: UI.RuntimeScope;
    limit: UI.ReadonlyRef<number>;
}

export function Counter({ scope, limit }: CounterProps) {
    const count = UI.ref(0);
    const label = scope.computed(() => `Clicks: ${count.value}`);
    const disabled = scope.computed(() => count.value >= limit.value);
    return (
        <frame width={180} height={86}>
            <text value={label} anchor={{ point: "TOP", y: -10 }} />
            <button value="Add one" disabled={disabled} width={112} height={24} onClick={() => { count.value++; }} />
        </frame>
    );
}

export function mountCounter(parent: FrameParent, runtime: UI.Runtime, limit: UI.ReadonlyRef<number>) {
    return mountNative(parent, runtime, scope => <Counter scope={scope} limit={limit} />);
}
