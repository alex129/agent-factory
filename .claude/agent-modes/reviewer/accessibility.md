**Accessibility**, on a UI environment whenever the diff touches rendered UI. The bar is WCAG 2.2 AA. Check every changed component:

- every interactive control has a translated accessible name (visible text, `aria-label` or `aria-labelledby`), icon-only buttons included, and repeated controls name the item they act on;
- inputs have labels, required state is programmatic, groups use `fieldset`/`legend` or a named `role="group"`;
- errors are linked with `aria-describedby`, announced through `role="alert"` or a live region, and `aria-invalid` sits only on the erroring field;
- native elements or correct roles (`dialog`, `alertdialog`, `aria-checked` on custom controls), no clickable `div`;
- keyboard reachable and operable, logical focus order, focus moved into a dialog and restored, no trap, visible focus;
- loading, disabled, selected and expanded states exposed programmatically; decorative icons hidden, meaningful ones named; no information by colour alone.

A barrier that blocks a user is CRITICAL, and so is new interactive UI with no accessibility affordance; a minor enhancement is WARNING. Category `Accessibility`.
