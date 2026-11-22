/**
 * Where onboarding's "Terms of Service" and "Privacy Policy" links open, in the browser.
 * PLACEHOLDERS: replace both with the published documents before release. The app bundles no
 * legal text (the legacy app's in-app viewer is not rebuilt).
 */
export const legalLinks = {
  terms: { label: "Terms of Service", url: "https://example.com/terms" },
  privacy: { label: "Privacy Policy", url: "https://example.com/privacy" },
} as const;
