// SPDX-License-Identifier: GPL-2.0-or-later
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/", "node_modules/", "shared/sky/ephemeris/generated.js"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      // One declaration per statement, and braces on anything that spans lines.
      "one-var": ["error", "never"],
      curly: ["error", "multi-line", "consistent"],
      "no-console": ["error", { allow: ["error"] }],
      "@typescript-eslint/consistent-type-imports": "error",
      // JerryScript can lose lexical `this` inside nested async arrow functions
      // (see docs/DESIGN.md), so classes capture it in a local before such callbacks.
      "@typescript-eslint/no-this-alias": "off",
      // The firmware runtime predates Error `cause`.
      "preserve-caught-error": "off",
    },
  },
  {
    rules: {
      // Prettier wraps code at 120 columns but leaves comments alone; they wrap by 100.
      "max-len": [
        "error",
        {
          code: 120,
          comments: 100,
          ignoreUrls: true,
          ignoreStrings: true,
          ignoreTemplateLiterals: true,
          ignoreRegExpLiterals: true,
          ignorePattern: "^\\s*// eslint-disable",
        },
      ],
    },
  },
  {
    // Promise mistakes are the easiest way to lose an error on a device with no debugger.
    files: ["shared/**/*.ts", "src/**/*.ts"],
    languageOptions: { parserOptions: { project: "./tsconfig.json" } },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      // Untrusted JSON is narrowed by hand; a `!` would skip a check rather than make one.
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/await-thenable": "error",
      // The standard library's types include these, but the runtime does not.
      "no-restricted-globals": ["error", { name: "Intl", message: "The BUSY Bar runtime has no Intl." }],
      // The type-checker cannot see methods the runtime lacks on built-in objects.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name=/^(normalize|toLocaleString|toLocaleDateString|toLocaleTimeString)$/]",
          message: "The BUSY Bar runtime has no String.prototype.normalize and no Intl.",
        },
      ],
    },
  },
  {
    // A forgotten await in a test lets it pass before its assertions run.
    files: ["test/**/*.ts"],
    languageOptions: { parserOptions: { project: "./tsconfig.test.json" } },
    rules: {
      "@typescript-eslint/no-floating-promises": [
        "error",
        // node:test runs and reports the promise that test() returns.
        { allowForKnownSafeCalls: [{ from: "package", name: ["test", "it", "describe"], package: "node:test" }] },
      ],
    },
  },
  { rules: { "no-duplicate-imports": ["error", { allowSeparateTypeImports: true }] } },
  {
    files: ["test/**", "eslint.config.js"],
    languageOptions: { globals: globals.node },
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
);
