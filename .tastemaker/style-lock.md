# Style lock - CodeSync Chrome Extension

Established: 2026-12-30. Source: reference URL `https://www.ihatepdf.cv/` (live CSS token extraction).

## Palette (Dark Mode - Default)
- Background: #060606 (role: pitch obsidian workbench and popup canvas)
- Surface: #111111 (role: tactile bevel-bordered cards and panels)
- Surface elevated: #1a1a1a (role: hover controls, secondary buttons, active tabs)
- Primary: #ffffff (role: stark high-contrast primary action buttons)
- Accent: #d4d4d4 (role: active links, highlights, focus ring)
- Border: #262626 (role: 1px hairline borders)
- Text primary: #fafafa - contrast vs background: 19.41 (WCAG AA pass, from `scripts/check_contrast.py`)
- Text muted: #a3a3a3 - contrast vs background: 8.02 (WCAG AA pass)
- Button label color: #090909 - contrast vs Primary (#ffffff): 19.91 (WCAG AA pass)
- Dark mode: runtime toggle - both modes ship, user-switchable (Dark `#060606` + Light warm archival paper `#f7f5f0` / `#fcfbf9` / `#1c1915`, matching `ihatepdf.cv`).

## Companion Palette (Light Mode - Warm Archival Paper)
- Background: #f7f5f0 (role: warm archival cotton paper canvas)
- Surface: #fcfbf9 (role: elevated tactile cards)
- Surface elevated: #ebe9e5 (role: secondary buttons, active tabs, hover states)
- Primary: #1c1915 (role: deep carbon ink primary action buttons)
- Accent: #52504e (role: restrained graphite accents)
- Border: #e2ded5 (role: warm hairline borders)
- Text primary: #1c1915 - contrast vs background: 16.07 (WCAG AA pass)
- Button label color: #fcfbf9 - contrast vs Primary (#1c1915): 16.93 (WCAG AA pass)

## Color contract

Legal pairings (Dark Mode, verified via `scripts/check_contrast.py --matrix text=#fafafa bg=#060606 surface=#111111 primary=#ffffff accent=#d4d4d4 border=#262626 on-primary=#090909`):
- Text-safe (>=4.5): bg/primary (20.26), primary/on-primary (19.91), text/bg (19.41), text/on-primary (19.08), surface/primary (18.88), text/surface (18.09), primary/border (15.13), text/border (14.50), bg/accent (13.67), accent/on-primary (13.43), surface/accent (12.74), accent/border (10.21)
- UI-safe (>=3.0 and <4.5): none
- Decorative (<3.0): primary/accent, text/accent, bg/border, border/on-primary, surface/border, bg/surface, surface/on-primary, text/primary, bg/on-primary

Legal pairings (Light Mode, verified via `scripts/check_contrast.py --matrix text=#1c1915 bg=#f7f5f0 surface=#fcfbf9 primary=#1c1915 accent=#52504e border=#e2ded5 on-primary=#fcfbf9`):
- Text-safe (>=4.5): text/surface (16.93), text/on-primary (16.93), surface/primary (16.93), primary/on-primary (16.93), text/bg (16.07), bg/primary (16.07), text/border (13.04), primary/border (13.04), surface/accent (7.76), accent/on-primary (7.76), bg/accent (7.37), accent/border (5.98)

## Typography
- Display/heading font: Archivo - tight geometric grotesque headings
- Body font: IBM Plex Sans - clean neutral sans for UI copy
- Mono font: IBM Plex Mono - code, repo slugs, branches, commit hashes, tabular numbers

## Shape language
- Corner radius: crisp tactile scale - `--radius-sm: 4px`, `--radius-md: 6px`, `--radius-lg: 10px`, `--radius-pill: 999px`
- Shadow depth: signature `ihatepdf.cv` micro-bevel card shadow (`--shadow-card`) + recessed input shadow (`--shadow-input`)
- Border usage: 1px hairline monochrome borders (`#262626` dark / `#e2ded5` light)

## Density & spacing
- Base unit: 4px (`--space-1` through `--space-6`)
- Compact/dense card internal padding: `space-3` (12px) for popup KPI cells and history items
- Content card internal padding: `space-6` (24px) for setup workbench cards
- Overall density: dense, quiet, hardware-minimalist utility

## Reference intelligence
- Design read: Monochrome utility workbench & browser popup inspired by `ihatepdf.cv`, mode Operate
- Dials: variance 4, motion 2, density 8, art direction 7
- Direction contract: Thesis: Pure monochrome obsidian & archival paper utility with zero decorative color clutter; only live status dots carry functional color.

## Mood descriptors
monochrome, tactile, archival, stark

## Assets
- Anchor asset: `icons/icon48.png` (monochrome obsidian tile with crisp white code/git mark and single live green commit dot)
- Brand marks: `src/assets/logos/` (7 monochrome SVG marks, auto-inverted cleanly in Light mode)

## Motion
- Feel: immediate, hardware-crisp
- Curves: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`
- Durations: press 120ms, panel 160ms, toast 180ms
- Reduced motion: all transitions and keyframes collapse under `@media (prefers-reduced-motion: reduce)`

## Do not
- No blue-slate SaaS dark tints or glowing gradients
- No em dashes in shipped UI copy
- No hardcoded border-radius or box-shadow values outside CSS tokens
