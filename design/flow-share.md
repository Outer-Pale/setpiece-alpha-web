# Flow: share and remove access

How an owner shares an example with a colleague by person id, takes that access away, and what the colleague sees before and after (OP-424, design plan step 2, AF-15, A4, A5, journey 3). Behaviour and words only, no looks. Screen states are in `design/screens.md` (Example detail, Share, Remove access dialog, Profile). T3-08 (OP-441) builds it.

This is the dialog in the app today. `design/share-by-name.md` has the words and states of the one that replaces it (People and access plan, 2.11).

How to read it: as in `design/flow-conflict.md`. Status and Code are what the server answers to trigger a branch; Source is pinned to `set-piece-project@cefd8de` (`contracts/SOURCE`) and to the `chassis-*@0.12.1` packages that commit uses. A branch with its own Words keys uses them; a branch that names only a Problem code uses that code's row in `design/message-catalogue.md` (T4-03). Flow words win inside this flow's dialogs (T4 review, decision 3).

## What the server does

- Share and remove access take a raw person id: a lowercase UUID (`example.ts:154`). There is no lookup by name or email, so the id must come from the colleague's Profile page (AF-06). The service checks only the pattern, not that the id belongs to someone in the organisation.
- Only the owner may share or remove access (`model.fga:13`, `can_share`); a viewer may only read (`model.fga:11`).
- Share needs `If-Match` and an `Idempotency-Key` (`example.ts:167`, `:172`). It moves the version and grants viewer in the same transaction, and also sends the grant to permissions straight after commit (`example.ts:176`, `:179`). If that direct call fails, the outbox still carries the grant, so the colleague gets access a little later (chassis-authz `grant.js:38-44`).
- Remove access needs both headers too (`example.ts:197`). It sends the revoke to permissions before it changes anything (`example.ts:203`). A failed revoke fails the request and stores nothing, and the share normally stands (`share.test.ts:124-140`). If permissions applied the revoke but its answer was lost, the colleague may already have lost access; a retry settles it either way. The fixed words of `unshare.failed` (review X-3) can overstate in that case: only "Nothing was changed" is certain. The flow never says the colleague still has access. A retry with the same key and the same `If-Match` sends the identical revoke and then succeeds (`share.test.ts:142-159`).
- Removing access from someone who never had it still succeeds and moves the version: permissions stores the revoke and asks OpenFGA to delete the tuple with `on_missing: "ignore"` (`services/permissions/src/store.ts:50-78`; chassis-authz `openfga-http.js:161`), then answers 204. So the success words say "{id} no longer has access", which is true either way, never "removed".
- There is no list of who an example is shared with (B6 and T1-05 are deferred, review X-10). To remove access, the owner types or pastes the id again.
- Sharing with someone who already has access, or with yourself, succeeds and only moves the version. There is no special branch.
- Until T1-02 (B5) merges, the read has no `access` field, so the app cannot hide actions from a viewer; S9 is that fallback. After it merges, a viewer sees no change actions at all (`design/screens.md`, Example detail, Viewer).

## Steps (journey 3)

1. Bob opens Profile, presses "Copy person id" and sends the id to Alice by chat or email.
2. Alice opens her example, presses "Share", pastes Bob's id into "Person id" and presses "Share".
3. The dialog closes and shows "Shared with {id}. They can open it now." The version goes up by one.
4. Bob reloads his list. The example is there, marked "Viewer". He opens it and sees its name, version and "Viewer", with no Rename, Delete, Share or Remove access.
5. Alice presses "Remove access", pastes Bob's id and presses "Remove access". The dialog closes and shows "{id} no longer has access." The version goes up by one.
6. Bob's next list load no longer shows the example. The link he had shows "Example not available".

## Branches

| Id | When | Status | Code | Source | What the person sees | Choices |
|---|---|---|---|---|---|---|
| S1 | The colleague gets their id | client | - | client | On Profile: the person id and "Copy person id" (`design/screens.md`, Profile). The share dialog's `share.hint.copy` tells the owner where the id comes from. | Copy the id and send it to the owner |
| S2 | The owner opens Share | client | - | client | Dialog `share.heading`, field `share.field`, hints `share.hint.copy` and `share.hint.check` | `share.submit` or `share.cancel` |
| S3 | The field does not hold a person id. Checked before sending, after trimming spaces and lowercasing, against the pattern in `example.ts:154` | client | - | client | `share.invalid` under the field. Nothing is sent. | Fix the id, then `share.submit` |
| S4 | The server refuses the id anyway | 400 | validation-failed | set-piece-project@cefd8de services/sample/src/routes/example.ts:168; chassis-http@0.12.1 dist/error-handler.js:92-99 | `share.invalid` under the field (the error's pointer is `/user`) | As S3 |
| S5 | Shared | 200 | - | set-piece-project@cefd8de services/sample/src/routes/example.ts:174-182 | The dialog closes. `share.done`. The page shows the new version. | None |
| S6 | The share or its permission check could not be made: OpenFGA or the service is down | 503 or 503 | authz-unavailable or unavailable | chassis-authz@0.12.1 dist/openfga-http.js:17; chassis-http@0.12.1 dist/error-handler.js:109 | After the app's automatic retries (T3-03), the catalogue row for the code, inside the dialog. The id stays. | `share.retry` sends it again with the same key. `share.cancel` |
| S7 | A twin of the same click is still running | 409 | idempotency-in-progress | chassis-http@0.12.1 dist/idempotency.js:92-93 | Share stays busy. The app waits and sends again with the same key (AF-21). | None |
| S8 | The key was reused with a different request. A bug in the app | 422 | idempotency-key-reused | chassis-http@0.12.1 dist/idempotency.js:89-90 | Catalogue row `idempotency-key-reused` | As the catalogue row says |
| S9 | The person may not share. Only when T1-02 has not merged and a viewer is shown the button | 403 | forbidden | set-piece-project@cefd8de services/sample/src/routes/example.ts:173; chassis-authz@0.12.1 dist/check.js:90 | Catalogue row `forbidden` inside the dialog | `share.cancel` |
| S10 | The example changed or was deleted | 412 or 404 | precondition-failed or not-found | flow-conflict C4, C6, C7 | As those branches | As those branches |
| U1 | The owner opens Remove access | client | - | client | Dialog `unshare.heading`, `unshare.body`, field `share.field` with the same S3 check before sending | `unshare.submit` or `share.cancel` |
| U2 | Access removed, or the id never had it | 200 | - | set-piece-project@cefd8de services/sample/src/routes/example.ts:205-212 | The dialog closes. `unshare.done`. The page shows the new version. | None |
| U3 | The revoke failed and nothing was stored: permissions or OpenFGA could not be reached | 503 | authz-unavailable | set-piece-project@cefd8de services/sample/src/routes/example.ts:203; chassis-authz@0.12.1 dist/revoke.js:75; chassis-authz@0.12.1 dist/revoke.js:77-80; chassis-authz@0.12.1 dist/revoke.js:162-166 | After the app's automatic retries, `unshare.failed` inside the dialog. The id stays. | `unshare.retry` sends it again with the same key and the same `If-Match`. `share.cancel` |
| U4 | Out of time before or during the revoke. The example was not changed, but the revoke may already have applied, so the colleague may already have lost access; a retry settles it either way | 504 | deadline-exceeded | chassis-authz@0.12.1 dist/revoke.js:139-141; chassis-authz@0.12.1 dist/revoke.js:163-164 | Catalogue row `deadline-exceeded` inside the dialog, with no retry button (`retryable: false`). The id stays. | `unshare.submit` again sends it with the same key and the same `If-Match`, as U3; safe because a revoke at the same version changes nothing (`services/permissions/src/store.ts:65-76`). `share.cancel` |
| U5 | permissions refused the revoke. A bug: sample may always revoke its own type | 4xx | revoke-refused | chassis-authz@0.12.1 dist/revoke.js:77-89 | Catalogue row for the code permissions sent, or `revoke-refused` | As the catalogue row says |
| U6 | The id in the path is not a person id. Only if the S3 check is skipped | 400 | validation-failed | set-piece-project@cefd8de services/sample/src/routes/example.ts:198; chassis-http@0.12.1 dist/error-handler.js:92-99 | `share.invalid` under the field (the error's pointer is `/params/user`) | Fix the id, then `unshare.submit` |
| U7 | Stale, deleted, refused, a twin still running, or a reused key | 412 or 404 or 403 or 409 or 422 | precondition-failed or not-found or forbidden or idempotency-in-progress or idempotency-key-reused | flow-conflict C5, C6, C7; flow-share S9, S7, S8 | As those branches | As those branches |
| V1 | The colleague, before the share, opens a link to it | 403 | forbidden | set-piece-project@cefd8de services/sample/src/routes/example.ts:38; chassis-authz@0.12.1 dist/check.js:90 | Not in their list. The link shows catalogue row `not-found-or-no-access`, "Example not available", after one request with no retry (A6) | `deleted.back` goes to the list |
| V2 | The colleague, after the share | 200 | - | set-piece-project@cefd8de services/sample/src/routes/example.ts:28-46; set-piece-project@cefd8de services/sample/src/authz/model.fga:11 | In their list on the next load. After T1-02, the row and the detail page are marked `viewer.label` and the detail page has no change actions; before it, there is no label and S9 applies. Normally at once; if the direct grant failed, a little later through the outbox. | Read; go back to the list |
| V3 | The colleague, after access is removed | 403 | forbidden | set-piece-project@cefd8de services/sample/test/share.test.ts:161-168; chassis-authz@0.12.1 dist/check.js:90 | Gone from their next list load. An open detail page shows `not-found-or-no-access` on its next read or reload (A5). | `deleted.back` goes to the list |

Not branches: 400 `idempotency-key-required` or `bad-request` (a missing or malformed key, chassis-http `idempotency.js:77-83`) is an app bug and shows its catalogue row.

## Words

| Key | Text |
|---|---|
| `share.heading` | Share this example |
| `share.field` | Person id |
| `share.hint.copy` | Ask your colleague to open Profile, copy their person id and send it to you. |
| `share.hint.check` | We can't check that an id belongs to a colleague. Check it before you share. |
| `share.invalid` | This is not a person id. It looks like 1b4e28ba-2fa1-11d2-883f-0016d3cca427. |
| `share.submit` | Share |
| `share.retry` | Retry |
| `share.cancel` | Cancel |
| `share.done` | Shared with {id}. They can open it now. |
| `unshare.heading` | Remove someone's access |
| `unshare.body` | Paste the person id you shared with. |
| `unshare.submit` | Remove access |
| `unshare.retry` | Retry |
| `unshare.done` | {id} no longer has access. |
| `unshare.failed` | Access not removed. Nothing was changed. |
| `viewer.label` | Viewer |

`{id}` is the person id as sent, after trimming and lowercasing. "Back to examples" is `deleted.back` from `design/flow-conflict.md`. "Example not available" is the catalogue's title for `not-found-or-no-access` (review X-13); this file does not own it.
