/**
 * How each score band is drawn: `text` is the class for a score number or band word on a card,
 * `fill` the colour variable for an arc. Keys are the score feature's band names, so a band from
 * `@/features/score` fits `BandName` as it is.
 */
export const bandStyles = {
  excellent: { text: "text-band-excellent-text", fill: "--color-band-excellent" },
  good: { text: "text-band-good-text", fill: "--color-band-good" },
  fair: { text: "text-band-fair-text", fill: "--color-band-fair" },
  weak: { text: "text-band-weak-text", fill: "--color-band-weak" },
  poor: { text: "text-band-poor-text", fill: "--color-band-poor" },
} as const;

/** A score band as UI components take it: its name for colour and its word for text. */
export type BandName = keyof typeof bandStyles;
