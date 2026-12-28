# Message catalogue

What the person reads for every Problem code and state the stack can send, and what they can do next (OP-425, design plan step 3; spec AF-22, AF-23, B7). It is the one source for the web app's error messages: T3-09 (OP-435) copies the table into `web/src/messages/catalogue.ts` and tests that the two stay equal.

## How to read it

- **Columns.** `key` is a Problem `code`, a status row (`status:429`, `status:4xx`, `status:5xx`), or a state the app finds itself (`no-connection`, `not-found-or-no-access`, `sign-in-stalled`, `app-error`). `source` says who sends it. `action` is one of `retry`, `sign-in`, `sign-out`, `go-back`, `report`, `none`. `input kept` says whether a form's typed text survives.
- **Picking a row.** By the answer's `code` (an underscore read as a hyphen); if no row has that code, or the answer is not a Problem, by `status:<nnn>`; then by `status:4xx` or `status:5xx`. With no answer at all, `no-connection`.
- **Reads.** A 400, 403 or 404 on a read of one example uses `not-found-or-no-access`, whatever the code (except `no-organization`), after one request and no retry (A6, AF-24; review X-13). A 404 on a change is the flow's Deleted state (`design/flow-conflict.md`). So `forbidden` is for a refused change, a refused list read or create, and the helper's CSRF or Origin check; `not-found` is for unknown paths and the helper's 404.
- **Retry.** The action column suggests what to do; it never turns on a Retry button by itself. Retry on screen follows the answer's `retryable` (T3-03's `canRetry`). No row says `retry`, or "try again", when any source of its code sends `retryable: false`. An answer that is not a Problem with status 429, 502, 503 or 504, or no answer at all, counts as retryable. The Share dialog's two reads, the names and the list of who has access, always offer Retry, because reading again is always safe (`design/share-by-name.md`).
- **Details line.** Under every message the app shows the code and `instance` in small type, for bug reports. It never shows `detail`, and no code appears in the title or body.
- **Flow words win in their own panels.** A branch in `design/flow-conflict.md`, or a state in `design/share-by-name.md`, with its own Words key uses that key (for example `unshare.failed`); a branch that names only a code uses its row here (T4 review, decision 3). The 412 conflict panel is the flow's; the `precondition-failed` row only repeats its heading.
- **Shown by the helper.** `sign-in-failed` and `unavailable` are also shown on the helper's sign-in failure page, which has no script: the row's title and body, and a link to sign in (review X-6).
- **Account not set up.** `no-organization` (words proposed by the People and access plan, 1.7) is the code edge-auth sends, in place of a plain `forbidden`, for a person who is signed in but in no organisation. Nothing works for that person, so on any call, a read included, the row takes the whole page (`design/screens.md`, Shell). edge-auth's other refusals stay `forbidden`.
- **Contact line.** When the operator has set a contact, the words `contact.help` (`design/screens.md`) show under the body of every row whose action is `retry`, `report` or `sign-out`, and of `sign-in-stalled`, `sign-in-failed`, `logout-failed` and `deadline-exceeded`. The helper's failure page shows it too. With no contact set the line is left out, and every body still makes sense without it. The other rows name what to do themselves, so they never show it. Proposed.
- **Rows for one state share a title,** so the person sees one state, with a body that fits the cause. The eight states have eight titles: 401, 403, 404, 429, 500, 503, 504 and no connection. `no-organization` is a 403 with a title of its own.

## Catalogue

| key | status | source | title | body | action | input kept |
|---|---|---|---|---|---|---|
| unauthenticated | 401 | chassis, edge-auth, helper | Your session has ended | Sign in again to carry on. Anything you typed is kept. | sign-in | yes |
| sign-in-stalled | none | web app (T3-04 loop guard) | Sign-in did not complete | Your browser may be blocking this site's cookies. Sign in once more, and report it if it happens again. | sign-in | yes |
| sign-in-failed | 400 | helper (sign-in failure page) | Sign-in didn't work | Start again from the sign-in page. | sign-in | no |
| logout-failed | 502 | helper (sign-out) | Sign-out may not have finished | You are signed out of this app, but maybe not everywhere. Sign in and sign out again to finish. | sign-in | no |
| no-organization | 403 | edge-auth | Your account isn't set up | You are signed in, but your account isn't in an organisation yet. Ask the person who gave you your account to add you, then sign out and sign in again. | sign-out | no |
| forbidden | 403 | chassis, edge-auth, permissions, helper | You can't do this | You don't have permission to do this. If you think you should, ask the example's owner. | go-back | yes |
| not-found | 404 | chassis, Kong, helper | Not found | The page or item you asked for isn't here. Go back to your examples. | go-back | yes |
| not-found-or-no-access | 400, 403 or 404 on a read | web app | Example not available | It may have been deleted, or it hasn't been shared with you. | go-back | no |
| precondition-failed | 412 | chassis | This example changed | It changed after you opened it. What you typed is kept, so you can choose what to do. | none | yes |
| validation-failed | 400 | chassis | Check what you entered | Some of what you entered can't be saved. Change it, then save again. | none | yes |
| payload-too-large | 413 | chassis, edge-auth | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| idempotency-in-progress | 409 | chassis | Still saving | Your earlier attempt is still being saved. Wait a moment, then try again. | retry | yes |
| too-many-requests | 429 | chassis | Too many requests | Setpiece is getting too many requests from you. Wait a minute before you carry on. | none | yes |
| status:429 | 429 | Kong rate limit (not a Problem) | Too many requests | Setpiece is getting too many requests. Wait a moment, then try again. | retry | yes |
| internal-error | 500 | chassis | Something went wrong on our side | This is a fault in Setpiece, not something you did. Copy the details below into a bug report. | report | yes |
| status:500 | 500 | any (not a Problem) | Something went wrong on our side | This is a fault in Setpiece, not something you did. Copy the details below into a bug report. | report | yes |
| status:5xx | other 5xx | any | Something went wrong on our side | This is a fault in Setpiece, not something you did. Copy the details below into a bug report. | report | yes |
| unavailable | 503 | chassis, edge-auth, Kong, helper | Temporarily unavailable | Part of Setpiece isn't answering right now. Try again in a few seconds. | retry | yes |
| authz-unavailable | 503 | chassis, permissions | Temporarily unavailable | Setpiece can't check who has access right now. Try again in a few seconds. | retry | yes |
| status:503 | 503 | Kong, no healthy target (not a Problem) | Temporarily unavailable | Part of Setpiece isn't answering right now. Try again in a few seconds. | retry | yes |
| status:502 | 502 | Kong (not a Problem) | Temporarily unavailable | Part of Setpiece isn't answering right now. Try again in a few seconds. | retry | yes |
| gateway-timeout | 504 | helper (chassis lists it but never sends it) | This took too long | Setpiece didn't answer in time. Try again. | retry | yes |
| status:504 | 504 | Kong upstream timeout (not a Problem) | This took too long | Setpiece didn't answer in time. Try again. | retry | yes |
| deadline-exceeded | 504 | chassis, edge-auth | This took too long | Setpiece didn't finish in time. If you were saving something, it may have been saved, so check before you do it again. | go-back | yes |
| relationship-invalid | 422 | chassis, permissions (through a revoke) | That access change didn't work | Setpiece refused this change of access. Copy the details below into a bug report. | report | yes |
| revoke-refused | 4xx | chassis (permissions refused a revoke) | That access change didn't work | Setpiece refused this change of access. Copy the details below into a bug report. | report | yes |
| bad-request | 400 | chassis, Kong, edge-auth (sends bad_request until OP-417 merges) | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| idempotency-key-required | 400 | chassis | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| idempotency-key-reused | 422 | chassis | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| unprocessable | 422 | chassis | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| conflict | 409 | chassis | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| unsupported-media-type | 415 | chassis | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| precondition-required | 428 | chassis | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| request-header-fields-too-large | 431 | Kong | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| status:4xx | other 4xx | any, including http-NNN | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | yes |
| no-connection | none | browser | Can't reach Setpiece | Check your connection, then try again. Anything you typed is kept. | retry | yes |
| app-error | none | web app (T3-09 error boundary) | That didn't work | This is a fault in the app, not something you did. Copy the details below into a bug report. | report | no |

## Codes left out

- `rate_limited` (edge-auth, 429): sent only on `POST /v1/service-tokens` (`services/edge-auth/src/service-token.ts:55`), which no Kong route serves, so it never reaches a browser. OP-417 renames it `too-many-requests`, which has a row.
- `invalid-page-token` (chassis-http `dist/pagination.js:4`, 400): the app only sends page tokens the service gave it. It would fall to `status:4xx`.
- `invalid_tuple`, `service_unavailable`, `invalid_input` and `not_found` (chassis-testing `dist/fake-openfga.js:43`, `:46`, `:58`, `:97`): only in the test fake of OpenFGA. They never reach a browser. This is the `not_found` the spec's B7 mentions.
- `already-invited`, `already-member`, `member-deactivated`, `email-unavailable` (409) and `email-not-sent` (503), from people's invite routes: the flow has words for each (`design/people-admin.md`, I5 to I9 and P9). The app never repeats these by itself.
- `last-admin` and `no-email` (409), and again `member-deactivated` and `email-not-sent`, from people's member routes: the person page has words for each (`design/people-admin.md`, D8, D10 and D11). The app never repeats these by itself.
- `new-owner-is-you` and `new-owner-not-active` (400), `not-the-owner` and `not-linked` (409), from sample's transfer route: the Transfer dialog has words for each (`design/people-admin.md`, T7 to T12). The app never repeats these by itself.
- `two-step-needed` (403), from every admin route in people and sample (plan 3.6): the pages of Organisation settings have words for it (`design/people-admin.md`, O3 and O4). The app never repeats it by itself.
- `csrf`: R1's contract table (`research/R1-session-helper.md`) names a 403 `csrf` for a missing header; the review's interface contract says the helper sends 403 `forbidden` with detail `csrf-header` or `origin`. The helper (OP-430) follows the contract. If it sent `csrf`, the answer would fall to `status:4xx`, which fits, because a correct app always sends the header.
- `detail` text of any Problem: never shown.

## Sources

Read at set-piece-project `cefd8de` (`contracts/SOURCE`) and the chassis `0.12.1` packages it uses (built `dist/` files, as the flow files cite them). The helper is not built yet: its codes are the review's interface contract ("Helper Problems", X-6) and R1's sign-out (`research/R1-session-helper.md`, the browser contract).

| key | where it is sent |
|---|---|
| unauthenticated | chassis-http `auth/verify.js:7`; edge-auth `authorize.ts:36`, `:50`, `:54`; helper (contract) |
| sign-in-stalled | T3-04's loop guard (`design/screens.md`, Shell) |
| sign-in-failed | helper callback, 400 (review X-6) |
| logout-failed | helper `POST /auth/logout`, 502 (R1 browser contract) |
| no-organization | edge-auth `authorize.ts:58`, when the token names no organisation (plan 1.8) |
| forbidden | chassis-authz `check.js:90`; chassis-http `auth/callers.js:13`, `:29`; edge-auth `authorize.ts:32`, `:58`, `:59`; permissions `routes/grants.ts:51` (through a revoke, `revoke.js:88`); helper (contract) |
| not-found | chassis-http `error-handler.js:123`; chassis-db `change.js:19`; chassis-authz `stored.js:26`, `revoke.js:123`; Kong `kong/kong.yaml:1849`; helper (contract) |
| not-found-or-no-access | app rule for a read (review X-13; `design/screens.md`, Example detail) |
| precondition-failed | chassis-http `etag.js:17` and chassis-authz `revoke.js:126` (`retryable: false`); chassis-db `change.js:5` (`true`) |
| validation-failed | chassis-http `error-handler.js:99` |
| payload-too-large | chassis-http `error-handler.js` CODES 413 (body over 1 MB, `http.js:62`); edge-auth's 16 KB body limit (`routes/authorize.ts:8`), passed on by Kong (`post.lua:43-48`). A form can't reach either: a name is at most 200 characters (`example.ts:14`) |
| idempotency-in-progress | chassis-http `idempotency.js:93`, `:106`, `:111` (`retryable: true`) |
| too-many-requests | chassis-http `error-handler.js` CODES 429 (`retryable` false by default, `problem.js:44`) |
| status:429 | Kong `rate-limiting`, body `{"message":"API rate limit exceeded"}` (OP-417's note on OP-425) |
| internal-error | chassis-http `error-handler.js:117`; chassis-db `extensions.js:7`; chassis-authz `revoke.js:20` |
| status:500, status:5xx | any answer that is not a Problem, or a 5xx with no row |
| unavailable | chassis-http `error-handler.js:109`, `http.js:109`, `auth/verify.js:41`; edge-auth `authorize.ts:51`; Kong `post.lua:34`, `kong/kong.yaml:177`; helper forward and sign-in page (contract, X-6) |
| authz-unavailable | chassis-authz `openfga-http.js:17`, `revoke.js:75`; permissions `apply.ts:19` |
| status:503 | Kong with no healthy target (`kong/kong.yaml` health checks) |
| status:502 | Kong, an upstream that refuses the connection (review X-6) |
| gateway-timeout | helper forward timeout (contract). chassis-http lists it in CODES, but `error-handler.js:102-103` uses CODES only for 4xx |
| status:504 | Kong's 16 s upstream timeout |
| deadline-exceeded | chassis-http `error-handler.js:90`, `deadline.js:22`, `:50`; chassis-authz `openfga-http.js:96`, `revoke.js:141`, `:164`, `stored.js:23` (all `retryable: false`); edge-auth's own 2 s budget (`routes/authorize.ts:21`), on reads too |
| relationship-invalid | chassis-authz `openfga-http.js:41`, passed on by permissions when OpenFGA refuses a revoke's delete (`apply.ts:35`), then by sample's revoke (`revoke.js:89`) |
| revoke-refused | chassis-authz `revoke.js:88-89` |
| bad-request | chassis-http `auth/callers.js:32`, `idempotency.js:82`, CODES 400; chassis-authz `revoke.js:118`; Kong `pre.lua:46`; edge-auth `authorize.ts:33` (`bad_request`) |
| idempotency-key-required | chassis-http `idempotency.js:78`; chassis-authz `revoke.js:115` |
| idempotency-key-reused | chassis-http `idempotency.js:90`, `:114` |
| unprocessable, conflict, unsupported-media-type | chassis-http `error-handler.js` CODES 422, 409, 415 |
| precondition-required | chassis-http `etag.js:14` |
| request-header-fields-too-large | Kong `pre.lua:37` |
| status:4xx | chassis-http `error-handler.js:103` (`http-<status>`), or any 4xx with no row |
| no-connection | the browser's fetch fails before any answer |
| app-error | a screen throws while it renders; the app's top-level error boundary (T3-09) shows it with the build stamp, and the failed call's row instead when the error is one |
