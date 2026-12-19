// AN-11: no request is made outside web/src/api. Shared by eslint.config.js and
// test/an11.test.ts (OP-427).
const message = "AN-11: only src/api makes requests; use the hooks from src/api.";
const objects = ["window", "globalThis", "self"];

export const an11Rules = {
  "no-restricted-globals": [
    "error",
    { name: "fetch", message },
    { name: "XMLHttpRequest", message },
  ],
  "no-restricted-properties": [
    "error",
    ...objects.flatMap((object) => [
      { object, property: "fetch", message },
      { object, property: "XMLHttpRequest", message },
    ]),
  ],
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        { group: ["openapi-fetch", "openapi-fetch/*"], message },
        // Only the index ("@/api") is public; the client and modules behind it are not (OP-428).
        { group: ["@/api/*", "**/api/*"], message },
      ],
    },
  ],
};
