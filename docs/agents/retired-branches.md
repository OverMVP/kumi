# Standalone branches retired on 2026-11-15

The four branch tips below share merge base df04155f841a8d4399deeba1fa6003deff2dd711. Their original commits are the archival tag targets. Find each tag at `archive/<retired-branch>`, for example `archive/feat/jsx-map`. This record compares the historical changes with standalone develop at 3e6bd2a46b16af08a75a1200acdcbacee4a3afe9.

| Retired branch | Original tip | Where its behavior lives |
| --- | --- | --- |
| feat/field-change | ad6bf12954bc793a6fc3273a046515c259667d2e | KumiUI’s 3f0fc65 introduced the typed settings callback and dispatch. KumiUI’s 16061fe moved the descriptors into the addon, where the settings host writes the bound field before invoking its edit callback. Standalone fcc734b removed the application settings DSL from core. Native controls retain typed callbacks. |
| feat/jsx-div | f6f4e7f8ee450d660f5fbd858d6e8d21cd8649ec | fcc734b implements the div frame alias. 08d0bd5 supplies reactive CSS variables with native inheritance and color resolution. |
| feat/jsx-map | 866592754ef55a76ef69ac83208d46f831dc4a2c | 49184f7 contains identical original transform, keyed-list runtime, example and export files. fcb712f adds isolated row scopes and narrows the syntax accepted for tracked JSX rows. |
| feat/persistent-store | b3194ddc56b25d8d628e9180030f27c64f0cb2d0 | 5ea8256 carries the original store and SavedVariables code. The store now lives in `@kumi/state`, while `savedVariablesStorage` remains in `@kumi/wow`. |

Tracked inline JSX rows now require an arrow callback returning one explicitly keyed JSX element directly. A function expression, a JSX row returned indirectly through a local variable, and a key derived from a local variable declared in the callback are outside the current contract. Existing supported lists retain keyed reconciliation. See [Lists](../components.md#lists).

This historical record applies to the named branch tips. For current native compiler behavior, see the [compiler guide](../compiler.md).
