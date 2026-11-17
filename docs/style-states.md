# State styles

The style compiler associates local class rules such as `.tab:hover` and `.tab:checked:hover` with the class's base style. Pass the compiled style to a native JSX element through `style`. A set of rules without a base rule also produces a class.

The native style shape accepts `stateStyles`. Each entry has a `when` list of states and a `paint` object. Use `hover`, `active`, `focus`, `disabled` and `checked`. A rule with more conditions has priority over one with fewer. At equal specificity a rule that includes `disabled` wins, then the later rule wins. Each matching rule applies only the properties it declares. Other properties retain their earlier values. A button can bind `checked` to its selected state, and a checkbox uses its existing checked binding.

The compiler accepts `color`, `background-color`, `border-color`, `opacity` and `background-image` in a state rule. Set `border-color` to one `#rrggbb` color or a CSS color token. It recolors every visible edge of an existing CSS border without changing its widths, radius, or content insets. When the state clears, each edge returns to its own base color. A background image accepts one quoted local texture path in `url(...)` or a client atlas in `atlas(...)`. Layout properties and unknown states produce compiler errors.

The WoW renderer observes the native pointer, press and edit focus scripts through the mounted scope. Hover-only styles preserve click propagation. Press observation for an ordinary frame forwards clicks by default. Control states follow their bound values. Changes use cached paint snapshots and update alpha, color or texture through native paint operations. A `Transition` around the styled element sets the duration and built-in easing for color changes. The host can provide `reduceMotion` to paint the final color immediately. Unmount stops pending updates and transitions.

Use `:hover` on interactive UI such as settings, windows and buttons. It enables mouse motion on the element's frame, so a passive HUD region over the world can intercept unit mouseover and tooltips beneath it.

Run `node --test builder/style-states.test.mjs builder/css-v1.test.mjs` for compiler checks and `npm run test:lua -- --require-lua tests/lua/style-states.ts tests/lua/native-style-states.ts` for paint resolution and native behavior.
