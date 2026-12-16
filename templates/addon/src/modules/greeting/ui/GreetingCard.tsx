import type { Binding, NodeRef } from "@kumi/core";
import { presets } from "@kumi/animation";
import { computed, watch, type ReadonlyRef } from "@kumi/state";
import styles from "./Greeting.module.css";
import { useAnimation } from "@kumi/wow";

// Both the HUD and Home use this description. Each card owns its playback.
const MESSAGE_FADE = presets.fadeIn({ from: 0.25, duration: 0.3 });

interface GreetingCardProps {
    readonly message: Binding<string>;
    readonly money: Binding<string>;
    /** A short note under the money, such as why an action did not work. Hidden while empty. */
    readonly notice: ReadonlyRef<string>;
    /** Each change fades the message in again. */
    readonly waves: ReadonlyRef<number>;
    readonly ref?: NodeRef<"frame">;
}

/** The greeting text and the player's money. */
export function GreetingCard(props: GreetingCardProps) {
    // Fade the new text in. Text uses alpha, not scale: scaling a font string stretches its glyphs.
    const refresh = useAnimation(MESSAGE_FADE);
    watch(
        () => props.waves.value,
        () => {
            refresh.play();
        },
    );
    return (
        <div className={styles.card} nodeRef={props.ref}>
            <span className={styles.message} value={props.message} ref={refresh.ref} />
            <span className={styles.money} value={props.money} />
            <span className={styles.notice} value={props.notice} shown={computed(() => props.notice.value !== "")} />
        </div>
    );
}
