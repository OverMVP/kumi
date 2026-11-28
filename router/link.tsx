import { createElement, type Binding, type UIElement, type UINode } from "../src/elements";
import { jsxMap } from "../src/keyed-list";
import { computed } from "../src/reactive-scope";
import type { ClassNames } from "../src/style-classes";
import { useNavigation } from "./navigation";

export interface LinkProps {
    readonly to: string;
    readonly className?: ClassNames | ((this: void, isActive: boolean) => ClassNames | undefined);
    readonly ariaLabel?: string;
    readonly disabled?: Binding<boolean>;
    readonly children?: UINode;
}

/** A route button whose checked state follows the window's active page. */
export function Link(this: void, { to, className, ariaLabel, disabled, children }: LinkProps): UIElement {
    const context = useNavigation();
    if (!context.ok) throw new Error("<Link> requires a router context");
    const { path, navigate } = context.value;
    const active = () => path.value === to;
    const checked = computed(active);
    const open = () => navigate(to);

    function render(style?: ClassNames) {
        return <button unstyled directKeyedLayout ariaLabel={ariaLabel} className={style}
            checked={checked} disabled={disabled} onClick={open}>{children}</button>;
    }

    if (typeof className !== "function") return render(className);
    const selectClass = className;
    return jsxMap(() => [active()], () => 0, isActive => render(selectClass(isActive)));
}
