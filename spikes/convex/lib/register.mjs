// Lets Node run the app's TypeScript read-only. Loaded with `node --import ./lib/register.mjs`.
//
// The repo runs its own scripts with Node's built-in type stripping (`node scripts/x.ts`), but
// none of them import `src/`, so nothing in the repo resolves the `@/` alias under Node. This hook
// does three things:
//   1. `@/x` resolves to `<repo>/src/x.ts` or `<repo>/src/x/index.ts` (tsconfig.json "paths").
//   2. Extensionless relative imports inside `src/` get `.ts` or `/index.ts`, as Metro would.
//   3. Two barrels are redirected to their pure module, because the barrel pulls in native code:
//      - `@/features/location` re-exports deviceLocation.ts (expo-location) and source.ts
//        (react-native, zustand). Scoring only needs geo.ts from it.
//      - `@/features/adapter` re-exports session.ts and bleCentral.ts (react-native-ble-manager).
//        Scoring and the lifecycle only need `speedInMph` from obd.ts.
//      Every name the score and lifecycle modules import from those barrels exists in the target
//      module, so a missing export would fail loudly at import.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(fileURLToPath(import.meta.url), "../../../..");
const src = path.join(repo, "src");

const redirects = {
  "@/features/location": path.join(src, "features/location/geo.ts"),
  "@/features/adapter": path.join(src, "features/adapter/obd.ts"),
};

/** The .ts file a path without an extension names, or null. */
function tsFile(base) {
  for (const candidate of [base, `${base}.ts`, path.join(base, "index.ts")])
    if (existsSync(candidate) && candidate.endsWith(".ts")) return candidate;
  return null;
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier in redirects)
      return { url: pathToFileURL(redirects[specifier]).href, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const file = tsFile(path.join(src, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    const parent = context.parentURL ? fileURLToPath(context.parentURL) : "";
    if (specifier.startsWith(".") && parent.startsWith(src) && path.extname(specifier) === "") {
      const file = tsFile(path.resolve(path.dirname(parent), specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
