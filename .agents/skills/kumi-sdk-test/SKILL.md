---
name: kumi-sdk-test
description: Run and write Kumi SDK tests - Lua 5.1 fixtures compiled by the native compiler, Node unit tests for the builder, and TypeScript checks. Use after changing SDK code or when adding a regression test.
---

# Test the SDK

```powershell
npm run check                                  # TypeScript over the SDK and tests
npm run test:unit                              # builder, CSS compiler, build scripts
npm run test:lua -- --require-lua              # every fixture in tests/lua
npm run test:lua -- --require-lua tests/lua/setup-store.ts   # one fixture
```

Lua needs `lua5.1`, `luajit`, or Python with lupa (`KUMI_PYLIBS` points to its folder).

## Write a Lua fixture

Create `tests/lua/<topic>.ts`. The runner compiles it with `kumi-pack --test-entry` and runs it with `("KumiTest", {})` as the addon varargs.

```ts
import { ref } from "@kumi/state";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function fireEvent(this: void, name: string): void;   // a mock defined below

loadstring(`function fireEvent(name) ... end`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

check(ref(1).value === 1, "A ref keeps its value");
print("topic: " + checks + " checks passed");
```

- In test mode every `declare function`/`declare const` in the test file binds to a Lua global. Define mocks with `loadstring`.
- Reactive work runs on the frame driver. Pass a driver to `createRuntime` and step it to flush watchers (see `tests/lua/setup-store.ts`).
- Write the fixture in the compiler's subset: top-level classes, owned collections, no RegExp.

## Unit tests

Node tests live next to the code as `*.test.mjs` (`builder/`, `scripts/`, `tests/`). They import TypeScript sources through `tests/support/ts-resolve.mjs`.
