import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import { an11Rules } from "./eslint.an11.js";

export default tseslint.config(
  { ignores: ["dist/", "playwright-report/", "test-results/", "src/api/generated/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat["recommended-latest"],
  { files: ["src/**/*.{ts,tsx}"], ignores: ["src/api/**"], rules: an11Rules },
);
