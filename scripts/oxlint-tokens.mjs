/**
 * oxlint plugin that keeps raw style values out of app code. src/ui/tokens.css is the only place
 * colours and sizes are defined, so in app/ and src/ this reports:
 *   - a colour literal in any string: `#1e58d8`, `rgba(...)`, `hsl(...)`
 *   - a Tailwind arbitrary value in a string, such as `text-[13px]` or `bg-[#fff]`
 *   - a number given to `fontSize`
 * .oxlintrc.json turns the rule on for those folders.
 */

const colour = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i;
const arbitrary = /(?:^|[\s:])[\w-]+-\[[^\]]+\]/;

function problemIn(text) {
  if (colour.test(text)) return "Raw colour. Use a colour token class such as `text-primary`.";
  if (arbitrary.test(text))
    return "Tailwind arbitrary value. Add a token to src/ui/tokens.css and use its class.";
  return null;
}

const noRawStyleValues = {
  meta: { type: "problem", schema: [] },
  create(context) {
    const check = (node, text) => {
      const message = problemIn(text);
      if (message) context.report({ node, message });
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
      Property(node) {
        const key = node.key.type === "Identifier" ? node.key.name : null;
        if (
          key === "fontSize" &&
          node.value.type === "Literal" &&
          typeof node.value.value === "number"
        )
          context.report({ node, message: "Raw font size. Use a `text-*` type token class." });
      },
    };
  },
};

export default {
  meta: { name: "tokens" },
  rules: { "no-raw-style-values": noRawStyleValues },
};
