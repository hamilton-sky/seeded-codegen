---
id: styled-app
title: The request names a look
use_when: the request names a library, a mood or a motion level (Material, dark and compact, paper-like, no animation)
triggers: [material, mui, tailwind, shadcn, dark, compact, paper, terminal, hacker, ocean, no animation, calm, look, style]
keys: [ui, kit, theme, motion]
---
1. `book style`.
2. Map the words: "Material" or "MUI" to `kit: "mui"`; "Tailwind" or "shadcn" to `kit: "shadcn"`; "dark, compact" to `theme: "dark-compact"`; "paper-like" to `paper`; "terminal" or "hacker" to `terminal`; "calm" or "no animation" to `motion: "none"`.
3. `check_spec` with the request: `request_style_ignored` fires when the request names a look and `ui` is missing.
4. `build --ui <name>`: a build without `--ui` ignores the `ui` key.

**Pitfall:** only the listed kit, theme and motion names exist; there is no key for a colour or a font.
