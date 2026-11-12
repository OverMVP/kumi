import * as UI from "@kumi/core";
import { For } from "@kumi/ui";

interface Member {
    id: number;
    name: string;
}

export function Roster({ members }: { members: UI.ReadonlyRef<readonly Member[]> }) {
    return (
        <box width={220} height={120}>
            <For each={members} keyBy={member => member.id}>
                {(member, index, scope) => {
                    const name = scope.computed(() => member.value.name);
                    const anchor = scope.computed<UI.Anchor>(() => ({ point: "TOPLEFT", x: 8, y: -8 - index.value * 20 }));
                    return <text value={name} anchor={anchor} />;
                }}
            </For>
        </box>
    );
}
