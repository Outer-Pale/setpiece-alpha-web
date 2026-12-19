# R2: a typed client from the sample contract

Spike for Linear OP-419 (T3-01), run 19 Dec 2026 in a cloud session. Contract read at set-piece-project `main` `cefd8de65f16eadc2cce8189e1ed5a2910996ee8` (`contracts/sample/openapi.yaml` last changed in `244690a`). Chassis read from the published `@outer-pale/chassis-http@0.12.1` (set-piece-project's catalog pin).

## Result

**Go, with the changes the 18 Dec reviews already made.** `openapi-typescript` 7.13.0 reads the OpenAPI 3.1.0 file as it is, with no warning, and `openapi-fetch` 0.17.0 types list, create and rename from it alone. Renaming `name` to `title` in a copy of the contract and regenerating makes `tsc --noEmit` fail at every call site. The undeclared headers go out and come back through a small wrapper.

What changes from the issue as written, because the reviews override it (T3-review R-1 and R-18; project review, "Cuts" item 4 and "Do not add"):

- **No `openapi-react-query`.** Its hooks return only `data` and throw only the parsed body, so no screen sees the `ETag` header or the status. The API layer (T3-03, OP-428) writes its TanStack Query hooks by hand over `openapi-fetch`.
- **`If-Match` is the `ETag` header as received**, never built from the body's `version`.
- **No contract drift workflow this sprint.** A10 is proven on every CI run by T3-03's mutation check, and the pin moves on purpose.

## What was run

The scratch project was in `.work/r2-scratch/` (not committed). It used the alpha's intake rule `minimumReleaseAge: 4320` and exact pins: `openapi-fetch 0.17.0`, `openapi-typescript 7.13.0`, `typescript 5.9.3`. `tsconfig` had `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.

| # | Command | Printed | Proves |
|---|---|---|---|
| C1 | `pnpm install` | `Packages: +35 … done`; no release-age refusal, no build script asked for | the three pins are eligible under the 3-day rule |
| C2 | `pnpm gen` | `openapi-typescript 7.13.0 · contract/openapi.yaml → src/sample.d.ts [49.9ms]` (357 lines) | the 3.1 file is read as it is |
| C3 | `pnpm check` (`tsc --noEmit`) | exit 0 | acceptance 1: list, create and rename compile from the generated file only |
| C4 | each `@ts-expect-error` in `src/negative.ts` removed in turn | `tsc` fails each time: TS2554 (unknown path), TS2353 (unknown body field), TS2345 (missing path parameter), TS2345 (plain string as ETag), TS18048 (`data` read before the error check) | the types are real, not `any`; `error` is typed as `Problem` from the `default` response |
| C5 | `node src/headers-smoke.ts` (fake `fetch`) | `headers smoke: ok` | `Idempotency-Key`, `If-Match` and `x-setpiece-csrf` go out as given; the `ETag` is read back; a 412 Problem arrives typed with its status; Kong's plain-JSON 429 arrives with its status and no Problem |
| C6 | `./a10-check.sh` (rename, regenerate, `tsc`) | five errors, then `OK: tsc failed after renaming name to title` | acceptance 2 (below) |
| C7 | `pnpm check` again | exit 0 | the check left the real types alone |

C6's output, which names every call site:

```
src/calls.ts(7,48): error TS2339: Property 'name' does not exist on type '{ id: string; title: string; version: number; }'.
src/calls.ts(12,13): error TS2353: Object literal may only specify known properties, and 'name' does not exist in type '{ title: string; } & {}'.
src/calls.ts(17,53): error TS2339: Property 'name' does not exist on type '{ id: string; title: string; version: number; }'.
src/calls.ts(23,13): error TS2353: Object literal may only specify known properties, and 'name' does not exist in type '{ title: string; } & {}'.
src/calls.ts(27,45): error TS2339: Property 'name' does not exist on type '{ id: string; title: string; version: number; }'.
src/negative.ts(8,3): error TS2578: Unused '@ts-expect-error' directive.
```

Lines 7, 17 and 27 are the list, create and rename reads; lines 12 and 23 are the create and rename bodies. The last line is expected: the negative test's "unknown field `title`" became a known field.

The rename must touch property keys only. `name:` is also the key of every path parameter (`name: id`), so a plain `sed s/name:/title:/` breaks the file. The spike's rule renames only a bare `name:` line and a `- name` entry in `required`:

```sh
sed -E 's/^( +)name:$/\1title:/; s/^( +)- name$/\1- title/' openapi.yaml
```

That renames request bodies too, which is why lines 12 and 23 fail. T3-03's CI step can use the same rule, or a YAML-aware script if it wants responses only; either way it asserts that `tsc` failed, not where.

## Header convention

The contract declares no header parameters and no response headers (`chassis-http` `buildOpenApi` emits path and query parameters only, `dist/openapi-export.js:54`). Which route needs what is in sample's route code:

| Route | `If-Match` | `Idempotency-Key` | Answers with `ETag` |
|---|---|---|---|
| `GET /v1/examples` | | | no |
| `GET /v1/examples/{id}` | | | yes (`example.ts:42`) |
| `POST /v1/examples` | | required (`:134`) | yes (`:148`) |
| `PATCH /v1/examples/{id}` | required (`:85`) | optional (`:80`) | yes (`:93`) |
| `DELETE /v1/examples/{id}` | required (`:112`) | optional (`:108`) | no |
| `POST /v1/examples/{id}/viewers` | required (`:172`) | required (`:167`) | yes (`:180`) |
| `DELETE /v1/examples/{id}/viewers/{user}` | required (`:204`) | required (`:197`) | yes (`:210`) |

The convention, all inside T3-03's wrapper and never in screens:

1. **`If-Match` is the `ETag` header exactly as the server sent it.** In the spike it is a branded type `Etag` that only `readEtag(response)` makes, so a change cannot be written without a read: passing a plain string fails `tsc` (C4). The list sends no `ETag`, so a change dialog takes its `WithEtag<Example>` from the detail query when it opens (T3-review R-6).
2. **`Idempotency-Key` is `crypto.randomUUID()`, made at submit, on all five change routes**, and reused for automatic retries and Retry (T3-review R-2). A UUID is 36 characters of hex and `-`, inside `IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/` (`dist/idempotency.js:4`). Rename and delete need no key, but with one a retried rename whose answer was lost replays instead of returning a false 412.
3. **`x-setpiece-csrf: 1` on every call**, set once as a client default header.
4. **Errors carry the status.** `openapi-fetch` hands back `{ data, error, response }`, so the wrapper sees the status and headers on every answer. The body counts as a `Problem` only when the content type is `application/problem+json`; Kong's own 429 is plain JSON.

The spike's wrapper, for T3-03 to start from:

```ts
import createClient from "openapi-fetch";
import type { components, paths } from "./sample.d.ts";

export type Problem = components["schemas"]["Problem"];
export type Etag = string & { readonly __brand: "Etag" };
export type WithEtag<T> = { data: T; etag: Etag };
export const newIdempotencyKey = (): string => crypto.randomUUID();
export const api = createClient<paths>({ baseUrl: "/api", headers: { "x-setpiece-csrf": "1" } });

export function readEtag(response: Response): Etag { /* throws when the header is missing */ }
export function toApiError(response: Response, body: unknown): ApiError { /* Problem only for application/problem+json */ }

export async function renameExample(id: string, name: string, etag: Etag, idempotencyKey: string) {
  const { data, error, response } = await api.PATCH("/v1/examples/{id}", {
    params: { path: { id } },
    body: { name },
    headers: { "if-match": etag, "idempotency-key": idempotencyKey },
  });
  if (error !== undefined) throw toApiError(response, error);
  return { data, etag: readEtag(response) };
}
```

Two findings for later issues, from the route code:

- **Share and unshare move the version** (`trx.change`, `example.ts:176`, `:207`). After its own share or unshare the client takes the new `ETag` from the answer; after someone else's, its next change gets 412.
- **Unshare revokes before it reads `If-Match`** (`example.ts:203` then `:204`). A stale unshare therefore removes the viewer and then answers 412, and a missing `If-Match` removes the viewer and then answers 428. The design-checkpoint order (revoke before change) is deliberate, but T4-02's `unshare.failed` words "Access not removed. Nothing was changed." are wrong for a 412 on unshare. T3-08 and T4-02 should treat a 412 on unshare as "access may already be removed": refetch, then offer "Remove anyway". The wrapper always sends `If-Match`, so the 428 case does not arise from the alpha.

## Sync and drift

- **Pin.** `contracts/SOURCE` holds one full 40-character set-piece-project SHA and a newline. It is the pin for both the contract and the stack (T3-review R-8; project review interface contract, "Platform pin").
- **Sync.** `pnpm contracts:sync <sha>` (`scripts/contracts-sync`, built by T3-03) refuses anything but 40 hex characters, fetches `https://raw.githubusercontent.com/Outer-Pale/set-piece-project/<sha>/contracts/sample/openapi.yaml` with `curl -fsSL` (the repository is public, so no token), and writes `contracts/sample/openapi.yaml` and `contracts/SOURCE`. Only sample's contract is copied: it is the only service the browser reaches.
- **Generated types are committed.** CI regenerates and runs `git diff --exit-code` ("Contract is current"), so a PR that moves the pin without regenerating is red. Whoever moves the pin regenerates and fixes `tsc` in the same PR.
- **Drift.** Not watched this sprint (T3-review R-18, project review "Non-blocking": no drift job). A10 holds for the pinned copy on every CI run; a platform change reaches the alpha only when someone moves the pin, and then `tsc` shows what broke. If the alpha outlives the sprint, a weekly `workflow_dispatch` job that syncs to `main`, regenerates and type-checks, committing nothing, is about 25 lines.

## Package versions and licences

Read from the npm registry on 19 Dec 2026, 21:45 UTC. The rule is `minimumReleaseAge: 4320` (3 days).

| Package | Pin | Published | Age | Licence | Notes |
|---|---|---|---|---|---|
| openapi-typescript | 7.13.0 (latest) | 11 Feb 2026 | 311 days | MIT | peer `typescript ^5.x`; dev dependency only |
| openapi-fetch | 0.17.0 (latest) | 11 Feb 2026 | 311 days | MIT | one dependency, `openapi-typescript-helpers ^0.1.0` |
| openapi-react-query | not used (0.5.4 latest) | 11 Feb 2026 | 311 days | MIT | rejected: hides headers and status (T3-review R-1) |
| typescript | 5.9.3 | 30 Sep 2025 | | Apache-2.0 | `latest` is 7.1.2 (2 days old, and outside the generator's `^5.x` peer); the catalog must stay on 5.x |
| @tanstack/react-query | 5.108.7 | 8 Dec 2026 | 11.6 days | MIT | for T3-03; 5.108.8 (17 Dec) is eligible from 20 Dec, 5.108.9 (18 Dec) from 21 Dec |

All three openapi-ts packages come from one repository (`openapi-ts/openapi-typescript`) and have had no release for ten months. That is no blocker for an alpha built to be replaced, but nobody should expect fixes upstream.

## Export proposal (written, not built)

For a chassis change after the alpha. The project review says yes to step 1 later, and no to step 2 in this sprint.

1. **`Idempotency-Key` as a header parameter.** `buildOpenApi` already has `route.idempotent`. For every non-GET route that is `required` or `optional`, add `{ in: "header", name: "Idempotency-Key", required: idempotent === "required", schema: { type: "string", pattern: IDEMPOTENCY_KEY_PATTERN.source } }` next to the path and query parameters (`openapi-export.js:54`). This is a few lines, and each service's committed `openapi.yaml` changes once. `openapi-fetch` then types the key through `params.header`, and a missing key on create fails `tsc`.
2. **`If-Match` and `ETag`, only if a second client needs them.** They come from `ifMatch()` and `setEtag()` calls inside handlers, so the export cannot see them. That needs a new route declaration field such as `conditional: true`, a required `If-Match` header parameter and an `ETag` response header in the export, and a chassis test that a route calling `ifMatch` declares it. It changes the route declaration API, so it is Harry's call.

## What T3-03 takes over

- The pins above, and `typescript` 5.9.3 in the catalog.
- The wrapper shape: `Etag` from `readEtag`, `WithEtag<T>`, `toApiError` with the content-type rule, `newIdempotencyKey`, the CSRF default header.
- A10: the rename rule and the "`tsc` must fail" assertion, as a `ci` step whose name starts `A10`.
- `contracts:sync`, `contracts/SOURCE`, committed generated types and the "Contract is current" step.
- The unshare finding above, passed on to T3-08 and T4-02.
