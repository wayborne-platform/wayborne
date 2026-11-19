# dtc-lookup, generic table

Vendored third-party data. Do not edit `generic.cpp` by hand.

- Source: [Gershy13/dtc-lookup](https://github.com/Gershy13/dtc-lookup), file
  `src/manufacturers/generic.cpp` at commit `a1f02ec1e81efe101c051221bbf5adc6d33e7585`,
  copied byte for byte (sha256 `65207ef8131944b0b9cd80e40858d5f0c423b469bbbf6540820ed8ae541895e2`).
- Licence: MIT, copyright (c) 2026 Gershy13. The full text is in `LICENSE` next to this file,
  copied from the same commit.

`scripts/generate-trouble-codes.ts` reads `generic.cpp` and writes
`src/features/diagnostics/troubleCodeDescriptions.ts`, which the app bundles. Run it with
`pnpm generate:trouble-codes` after updating `generic.cpp`, and commit both files together.

The generator keeps only generic powertrain codes (P0xxx and P2xxx). It drops the B, C and U
entries because several name the wrong module (U0140 and U0155 are swapped, for one), and it
drops P2110, P2111 and P2112 because their wording disagrees with SAE J2012. Check any new or
changed entry against SAE J2012 before shipping it.
