
# Style control states

Use native style states for pointer, focus, disabled, and selected feedback. A build step that supports local state selectors can generate a class from rules like these.

```scss
.action {
  background-color: #202b3b;
  color: #e5ecf7;
}

.action:hover {
  background-color: #30425a;
}

.action:disabled {
  opacity: 0.45;
}
```

Pass the generated class through `className`. Bind `checked` on a button when it represents a selection. Checkboxes use their own checked binding. The renderer tracks native pointer and focus scripts on the owning scope; unmount releases the bindings.

State rules accept `color`, `background-color`, `border-color`, `opacity`, and `background-image`. These rules update paint. Layout stays in the base rule. A border color changes the existing edges without changing their widths. Native states include `hover`, `active`, `focus`, `disabled`, and `checked`. Rules with more matching conditions take precedence, followed by `disabled` and then author order.

The npm starter's small Sass adapter accepts plain classes. A host that needs pseudo-classes can use [the selector parser](../builder/style-states.mjs), call `compileCssDeclarations` with `state: true`, and attach the resulting `{ when, paint }` entries as the class's `stateStyles`. [Native CSS](css-v1.md) and [the style tests](../builder/style-states.test.mjs) show the supported selector and paint behavior.

Use hover styles on a region intended to receive pointer input. WoW enables mouse motion on that frame, which can affect unit mouseover behind it. A mounted `Transition` can set color timing; the host's reduced-motion option applies the final paint immediately.
