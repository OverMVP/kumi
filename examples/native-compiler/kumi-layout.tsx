/** @jsx UI.createElement */
/** @jsxFrag UI.Fragment */
/// <reference path="../../src/jsx.d.ts" />
import * as UI from "../../src/elements";
import type { PropsWithChildren } from "../../src/elements";
import type { ReadonlyRef } from "../../src/reactivity";
import type { Result } from "../../src/result";

export { solveLayout } from "../../src/flex-layout";
export { prepareStyleStates } from "../../src/style-states";

function Header(props: PropsWithChildren<{ caption: string }>) {
    return <text>{props.caption}{props.children}</text>;
}

export function authoredLayout(title: ReadonlyRef<Result<string>>) {
    const sizes = { width: 420, height: 120 };
    const tone = { className: "wizard-card", opacity: 0.65 };
    return (
        <frame {...sizes} className={tone} style={{ opacity: 0.9 }}>
            <>
                {false}{undefined}<Header key="title" caption="Kumi &amp; WoW">{title}</Header>
            </>
            <select value="first" label="Plan">
                <option value="first">Preset</option>
                <option value="second"/>
            </select>
        </frame>
    );
}

export function authoredList(rows: ReadonlyRef<readonly { id: string; caption: string }[]>) {
    return <frame>{rows.value.map(row => <text key={row.id} value={row.caption} />)}</frame>;
}
