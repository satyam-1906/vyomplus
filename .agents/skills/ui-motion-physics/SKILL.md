---
name: ui-motion-physics
description: Implements GPU-accelerated micro-interactions, tactile button feedback, and accessible transitions. Trigger when adding animations, modals, drawers, tabs, or interactive controls.
---

# Motion & Micro-Interaction Rules
- **GPU-Only Properties:** Animate only `transform` and `opacity`. Never animate `width`, `height`, `top`, `left`, or `margin`.
- **Snappy Easing Curves:** Use `cubic-bezier(0.22, 1, 0.36, 1)` for entrances and `cubic-bezier(0.16, 1, 0.3, 1)` for interactive state changes. Keep UI feedback between `120ms` and `240ms`.
- **Tactile Feedback:** Apply `active:scale-[0.97]` on clickable buttons/cards and smooth shared-element or sliding indicators for tabs and segmented controls.
- **Accessibility:** Always wrap non-essential motion in `@media (prefers-reduced-motion: no-preference)`.
