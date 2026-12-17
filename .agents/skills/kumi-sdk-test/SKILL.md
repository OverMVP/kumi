---
name: kumi-sdk-test
description: Run and write Kumi SDK tests - Lua 5.1 fixtures compiled by the native compiler, Node unit tests for the builder, and TypeScript checks. Use after changing SDK code or when adding a regression test.
---

# Test the SDK

```powershell
npm run check                                  # TypeScript over the SDK and tests
npm run test:unit                              # builder, CSS compiler, build scripts
npm run test:performance                       # runtime budgets, README examples, Lua output and diagnostics
npm run test:lua -- --require-lua              # every fixture in tests/lua
npm run test:lua -- --require-lua tests/lua/setup-store.ts   # one fixture
node scripts/lua-tests.mjs --require-lua --workspace ../my-addon tests/bench.ts   # a test or bench of an addon, built with its tsconfig
```

Lua needs `lua5.1`, `luajit`, or Python with lupa (`KUMI_PYLIBS` points to its folder). The runner rebuilds `kumi-pack` with Cargo; after a change in `builder/src`, make sure that rebuild ran before trusting the results.

Use `tests/lua/sdk-performance.ts` for assertions on warmed calls. Warm the driver and caches, stop the collector for a bounded loop, restart it before assertions and check that the requested work ran. Include cancellation, disposal and a changed input beside unchanged data. Keep printed observations from `tests/lua/reactive-bench.ts` separate from allocation budgets. A mock Lua heap measurement cannot predict client FPS.

Run `check:starter` separately from native fixture runs on Windows since both can rebuild the same executable.

## Write a Lua fixture

For JSX changes run `npm run test:performance`. Use `jsx-rows.tsx` for element setup, `jsx-mounted.tsx` for native region counts and lifetime, `jsx-bindings.tsx` for branch changes and getter order, and `hud-parts.tsx` for the cost of fresh labels versus an existing FontString. Keep idle, update, rebind and disposal separate from mount. Report allocation figures separately from live frame times.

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
- Reactive work runs on the frame driver in one flush per frame. Pass a driver to `createRuntime` and step it to flush watchers (see `tests/lua/setup-store.ts`).
- Mock WoW regions with one shared method table and per-region fields (see `tests/lua/reactive-bench.ts`), so the mock does not dominate memory numbers.
- Write the fixture in the compiler's subset: top-level classes, owned collections, no RegExp.

## Unit tests

Node tests live next to the code as `*.test.mjs` (`builder/`, `scripts/`, `tests/`). They import TypeScript sources through `tests/support/ts-resolve.mjs`.
