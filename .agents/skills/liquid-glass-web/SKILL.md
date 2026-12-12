---
name: liquid-glass-web
description: Implements realistic Apple-style liquid glass UI surfaces for the web using layered CSS highlights, subtle refraction via SVG displacement maps, and cross-browser fallbacks. Trigger when building glass cards, navbars, pills, modals, or floating controls.
---

# Web Liquid Glass Implementation Rules

## 1. Visual Anatomy (Never Use Flat Blur Alone)
Every liquid glass surface must combine four distinct optical layers:
1. **Translucent Base Tint:** Low-opacity surface fill (`rgba(255, 255, 255, 0.12)` in light mode, `rgba(20, 20, 25, 0.25)` in dark mode) paired with a moderate blur (`blur(12px) saturate(160%)`).
2. **Specular Rim Highlight:** Directional inner light border using `box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.55), inset 0 -1px 1px rgba(255, 255, 255, 0.15)` and a subtle `1px solid rgba(255, 255, 255, 0.28)` border.
3. **Depth Shadow:** Soft ambient drop shadow (`0 12px 32px rgba(0, 0, 0, 0.14)`) to separate the floating glass from the background.
4. **Edge Refraction (Chromium Enhancement):** Apply a hidden SVG `<filter>` using `<feDisplacementMap>` to bend background pixels near the border.

## 2. SVG Refraction & Browser Fallbacks
- Always include `color-interpolation-filters="sRGB"` on the SVG `<filter>` element so neutral gray (`128`) does not shift or ghost the backdrop.
- Because `backdrop-filter: url(#liquid-glass)` only renders in Chromium-based browsers and fails silently in Safari/Firefox, **always** declare standard CSS `backdrop-filter: blur(12px) saturate(160%)` first, then progressively enhance with `url(#liquid-glass)` only when Chromium is detected.
- Include `@media (prefers-reduced-transparency: reduce)` to fall back to a solid, high-contrast background (`rgba(255, 255, 255, 0.92)` or `rgba(18, 18, 22, 0.92)`).

## 3. Performance & Contrast Guardrails
- Never apply liquid glass to full-page containers or large scrolling lists; restrict it to floating controls (navbars, pills, modals, active cards).
- Never animate `blur()` radius or displacement `scale` per frame; animate `transform` and `opacity` instead.
- Ensure text inside glass surfaces meets WCAG AA contrast (add a subtle dark or light text-backdrop scrim if the underlying content is high-contrast).
