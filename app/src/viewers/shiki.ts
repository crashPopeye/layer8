/** The shiki options every highlighted view shares; the replaced colors are the comments', for contrast on tinted lines. */
export const shikiOptions = {
  themes: { light: "github-light-high-contrast", dark: "github-dark-default" },
  defaultColor: false,
  tokenizeMaxLineLength: 2000,
  colorReplacements: {
    "github-light-high-contrast": { "#66707b": "#59636e" },
    "github-dark-default": { "#8b949e": "#9aa3ad" },
  },
} as const;
