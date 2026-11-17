import { createElement } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";

interface Member {
    id: number;
    name: string;
}

export function Roster({ members }: { members: ReadonlyRef<readonly Member[]> }) {
    return (
        <box width={220} height={120}>
            {members.value.map((member, index) => (
                <span key={member.id} anchor={{ point: "TOPLEFT", x: 8, y: -8 - index * 20 }}>{member.name}</span>
            ))}
        </box>
    );
}
