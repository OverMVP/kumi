/** @jsx createElement */
/** @jsxFrag Fragment */
import { createElement, Fragment } from "./layout-factory";

function Header(props: { caption: string }) {
    return <label caption={props.caption}/>;
}

export function view() {
    const sizes = { width: 420, height: 120 };
    return (
        <frame {...sizes} visible>
            <Header caption="Kumi &amp; WoW"/>
            <>
                ready
                to mount
            </>
        </frame>
    );
}
