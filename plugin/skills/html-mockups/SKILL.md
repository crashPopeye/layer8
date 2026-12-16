---
name: html-mockups
description: Build a rough HTML mockup of UI components or screens in the product's own style, with states and annotations, when the user asks for a mockup. Writes NN-mockup-<slug>.html.
argument-hint: "[screen or component to mock up]"
---

# HTML mockups

A mockup is for exploring a design, not for shipping it. Keep it rough and fast.

## 1. Orient

Read `layer8://here` (MCP server `layer8`): `artifacts` (also `$LAYER8_ARTIFACTS`), `worktree`. Read the artifacts that describe the feature (ticket, research, design discussion).

Find the product's look in the worktree: CSS variables, the Tailwind or theme config, the shared components for buttons, inputs and panels. Note the colours, fonts, sizes, spacing, corner radius and icon style. When there is no UI to match, use a plain neutral style.

## 2. Build

Write one self-contained file. Put all CSS in one `<style>` block and all JS in one `<script>` block, and inline icons as SVG. layer8 shows the file alone in a sandboxed frame, so links to sibling `.css`, `.js` or image files do not load.

Start from this shell:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Mockup: [description]</title>
  <style>
    :root {
      /* the product's tokens: background, text, muted text, accent, success, warning, error, border */
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: /* the product's font */; padding: 40px; line-height: 1.5; }
    .annotation { margin-top: 16px; padding: 12px; border: 1px dashed; font-size: 12px; }
  </style>
</head>
<body>
  <h1>[Mockup title]</h1>
  <!-- one section per state, each with its annotation -->
</body>
</html>
```

- Reuse the product's tokens and component shapes, so the mockup reads as part of the product.
- Show the states that matter side by side: empty, loading, filled, error, hover or selected, before and after.
- Add an annotation under each state for behaviour the picture cannot show: what a click does, when the state appears, what is still open.
- Use realistic labels and data, not lorem ipsum.
- Make it work at desktop and mobile widths when the screen exists on both.

## 3. Finish

Save it in the artifacts folder as `NN-mockup-<slug>.html`, where `NN` is one more than the highest two-digit prefix in the folder. layer8 lists it under the task. Give the user its file name and one line per state it shows.
