import type { Binding, NodeRef } from "@kumi/core";
import { presets } from "@kumi/animation";
import { watch, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { useAnimation } from "@kumi/wow";

interface GreetingCardProps {
    readonly message: Binding<string>;
    readonly money: Binding<string>;
    /** Changes of this value play a short pop on the message. */
    readonly waves: ReadonlyRef<number>;
    readonly ref?: NodeRef<"frame">;
}

/** The greeting text and the player's money. */
export function GreetingCard(props: GreetingCardProps) {
    const pop = useAnimation(presets.popIn({ scale: 1.08 }));
    watch(() => props.waves.value, () => { pop.play(); });
    return (
        <div className={styles.card} nodeRef={props.ref}>
            <span className={styles.message} value={props.message} ref={pop.ref} />
            <span className={styles.money} value={props.money} />
        </div>
    );
}
