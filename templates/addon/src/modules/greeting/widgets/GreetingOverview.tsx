import { storeToRefs } from "@kumi/state";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { Button } from "../../../shared/ui/Button";
import { useGreetingStore } from "../model/greeting.store";
import { GreetingCard } from "../ui/GreetingCard";

/** The window's home page content. */
export function GreetingOverview() {
    const greeting = useGreetingStore();
    const { message, money, notice, waves } = storeToRefs(greeting);
    return (
        <div className={styles.overview}>
            <GreetingCard message={message} money={money} waves={waves} notice={notice} />
            <Button primary label="Wave" onClick={greeting.wave} />
            <span
                className={styles.hint}
                value="Drag the grip on the panel to move it. Type /__ADDON_SLASH__ to open this window."
            />
        </div>
    );
}
