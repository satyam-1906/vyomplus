---
name: ui-states-a11y
description: Enforces complete UI states (loading, empty, error) and keyboard/screen-reader accessibility. Trigger when building forms, data tables, lists, feeds, or interactive widgets.
---

# Component States & Accessibility Rules
- **Four Mandatory States:** Every data-driven view must handle **Loading** (skeleton matching final layout dimensions), **Empty** (clear message + primary action), **Error** (actionable retry), and **Populated** states.
- **Interactive Affordances:** Every interactive element requires distinct `:hover`, `:focus-visible` (high-contrast focus ring), `:active`, and `:disabled` states.
- **Semantic HTML & Touch Targets:** Use native `<button>`, `<dialog>`, and `<label>` elements. Ensure mobile touch targets are at least `44x44px`.
