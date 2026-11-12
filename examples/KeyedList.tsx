/** @jsx createElement */
import { createElement, type ReadonlyRef } from "@kumi/core";

interface Member {
    id: number;
    name: string;
}

export function Roster({ members }: { members: ReadonlyRef<readonly Member[]> }) {
    return (
        <box width={220} height={120}>
            {members.value.map((member, index) => (
                <text key={member.id} value={member.name} anchor={{ point: "TOPLEFT", x: 8, y: -8 - index * 20 }} />
            ))}
        </box>
    );
}
