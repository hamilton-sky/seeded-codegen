---
id: style
order: 110
title: "Style: kit, theme, motion"
read_when: the request names a library, a mood ("dark", "compact", "paper-like", "terminal") or motion
keys: [ui, kit, theme, motion]
triggers: [material, mui, tailwind, shadcn, dark, dark mode, compact, paper, paper-like, terminal, hacker, ocean, calm, animation, no animation, modern, look, style, theme, colours, colors, design system]
related: [layout, copy, recipes]
tokens: 1300
---
# Style: kit, theme, motion

## What it is

`ui` sets how the generated app looks, with three independent choices: the **kit** (the component library), the **theme** (colours, corner radii, density, font) and the **motion** level. Each is optional; the defaults are `panel-frame-ui`, `default` and `subtle`. Themes are kit-neutral: `paper` looks like paper in every kit. A build without `--ui` ignores `ui`.

## When to use

| The request says | Set |
|---|---|
| "Material", "MUI", "Google-style" | `"kit": "mui"` |
| "Tailwind", "shadcn" | `"kit": "shadcn"` |
| "dark", "compact", "dense", "lots of rows at a glance" | `"theme": "dark-compact"` |
| "paper-like", "print", "document" | `"theme": "paper"` |
| "terminal", "hacker", "green on black" | `"theme": "terminal"` |
| "blue", "nautical", "calm and cool" | `"theme": "ocean"` |
| "no animation", "static", "calm", "reduced motion" | `"motion": "none"` |
| "lively", "polished", "animated" | `"motion": "full"` |
| nothing about looks | leave `ui` out |

## Spec example

```spec
{ "ui": { "kit": "shadcn", "theme": "paper", "motion": "none" },
  "resources": [ { "name": "Note", "path": "notes",
    "fields": [ { "name": "title", "type": "string" } ],
    "refs": [], "operations": ["create", "list", "get", "update", "delete"], "filters": [], "counters": [] } ] }
```

## Options (generated)

<!-- gen:style-tables -->

## What it generates

- The kit's adapter and the theme's tokens written into the app (`src/web/ui/`): colours for light and dark, radii, density and font. Every kit maps the same tokens, so switching the kit changes the components and keeps the look.
- `motion: "none"` removes every transition; `subtle` fades and slides; `full` adds springs and list animation. The operating system's reduced-motion setting always wins.

## Pitfalls

- A request that names a look and a spec with no `ui` builds the default look. (lint `request_style_ignored`)
- Only the listed kit and theme names exist: `ui.theme: "midnight"` is refused. (errors `ui_theme_unknown`, `ui_kit_unknown`)
- `ui` is for looks only: widths, colours and spacing per element are not in the spec.

<!-- gen:pitfalls style -->

## Related

`layout` · `copy` · recipe `styled-app`
