/**
 * How each score band is drawn: `text` is the class for a score number or band word on a card,
 * `fill` the colour variable for an arc, `bar` the class for a progress fill, and `tint` the class
 * behind the band word on Home's dial. Keys are the score feature's band names, so a band from
 * `@/features/score` fits `BandName` as it is.
 */
export const bandStyles = {
  excellent: {
    text: "text-band-excellent-text",
    fill: "--color-band-excellent",
    bar: "bg-band-excellent",
    tint: "bg-band-excellent-tint",
  },
  good: {
    text: "text-band-good-text",
    fill: "--color-band-good",
    bar: "bg-band-good",
    tint: "bg-band-good-tint",
  },
  fair: {
    text: "text-band-fair-text",
    fill: "--color-band-fair",
    bar: "bg-band-fair",
    tint: "bg-band-fair-tint",
  },
  weak: {
    text: "text-band-weak-text",
    fill: "--color-band-weak",
    bar: "bg-band-weak",
    tint: "bg-band-weak-tint",
  },
  poor: {
    text: "text-band-poor-text",
    fill: "--color-band-poor",
    bar: "bg-band-poor",
    tint: "bg-band-poor-tint",
  },
} as const;

/** A score band as UI components take it: its name for colour and its word for text. */
export type BandName = keyof typeof bandStyles;
