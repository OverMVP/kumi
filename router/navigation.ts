import type { RegisteredPath } from "@kumi/core";
import { createContext } from "../src/context";
import type { ReadonlyRef } from "../src/reactivity";
import { fail, ok, type Protect, type Result } from "../src/result";

export interface Navigation<Path extends string = string> {
    readonly path: ReadonlyRef<Path | undefined>;
    navigate(this: void, path: Path): void;
}

const context = createContext<unknown>();
const missingNavigation = fail("Navigation requires a router context");

/** Run view setup with the navigation state of its host. */
export function withNavigation<Path extends string, View>(this: void, navigation: Navigation<Path>,
    render: (this: void) => View, protect: Protect): Result<View> {
    return context.run(navigation, render, protect);
}

export function useNavigation<Path extends string = RegisteredPath>(this: void): Result<Navigation<Path>> {
    const navigation = context.use();
    return navigation === undefined ? missingNavigation : ok(navigation as Navigation<Path>);
}
