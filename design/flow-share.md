# Flow: share and remove access

What the server does when an owner shares an example or takes access away, and what the colleague sees before and after (OP-424, design plan step 2, AF-15, A4, A5, journey 3). What the owner sees, with every word, is in `design/share-by-name.md`.

How to read it: as in `design/flow-conflict.md`. Status and Code are what the server answers to trigger a branch; Source and the line numbers are those of `set-piece-project@cefd8de` and the `chassis-*@0.12.1` packages that commit uses, from before the app's present pin (`contracts/SOURCE`). A branch that names a Problem code uses that code's row in `design/message-catalogue.md` (T4-03). The bullets that name a plan describe the platform since that plan merged.

## What the server does

- Share and remove access take a person id (`example.ts:154`), which the app gets from `GET /v1/people`: every active colleague's id, with their name and email when they have them (plan 2.3). That service has no search, so typed names stay out of its logs.
- Share asks the people service whether the person is an active colleague (plan 2.8). If not, it answers 400 `validation-failed` pointing at `/user` and changes nothing. If it can't ask, because the people service or Keycloak is down, it answers 503 `unavailable`, which can be retried. Remove access doesn't ask, so someone who has left can still be removed.
- Only the owner may share or remove access (`model.fga:13`, `can_share`); a viewer may only read (`model.fga:11`).
- Share needs `If-Match` and an `Idempotency-Key` (`example.ts:167`, `:172`). It moves the version and grants viewer in the same transaction, and also sends the grant to permissions straight after commit (`example.ts:176`, `:179`). If that direct call fails, the outbox still carries the grant, so the colleague gets access a little later (chassis-authz `grant.js:38-44`).
- Remove access needs both headers too (`example.ts:197`). It sends the revoke to permissions before it changes anything (`example.ts:203`). A failed revoke fails the request and stores nothing, and the share normally stands (`share.test.ts:124-140`). If permissions applied the revoke but its answer was lost, the colleague may already have lost access; a retry settles it either way. So `unshare.failed` says the colleague may or may not still have access. The flow never says the colleague still has access. A retry with the same key and the same `If-Match` sends the identical revoke and then succeeds (`share.test.ts:142-159`).
- Removing access from someone who never had it still succeeds and moves the version: permissions stores the revoke and asks OpenFGA to delete the tuple with `on_missing: "ignore"` (`services/permissions/src/store.ts:50-78`; chassis-authz `openfga-http.js:161`), then answers 204. So the success words say "{person} no longer has access", which is true either way, never "removed".
- `GET /v1/examples/{id}/holders` lists who has access, by person id, to the owner only; anyone else gets 403 (plan 2.7). When permissions can't be read it answers 503 `authz-unavailable`, never an empty list. Someone whose removal hasn't been applied yet stays listed.
- Sharing with someone who already has access, or with yourself, succeeds and only moves the version. The dialog offers neither.
- The read's `access` field says what the person may do. A viewer sees no change actions at all (`design/screens.md`, Example detail, Viewer).

## What the colleague sees (journey 3)

1. Alice shares her example with Bob, by name (`design/share-by-name.md`).
2. Bob reloads his list. The example is there, marked "Viewer". He opens it and sees its name, version and "Viewer", with no Rename, Delete or Share.
3. Alice removes his access.
4. Bob's next list load no longer shows the example. The link he had shows "Example not available".

## Branches

| Id | When | Status | Code | Source | What the person sees | Choices |
|---|---|---|---|---|---|---|
| V1 | The colleague, before the share, opens a link to it | 403 | forbidden | set-piece-project@cefd8de services/sample/src/routes/example.ts:38; chassis-authz@0.12.1 dist/check.js:90 | Not in their list. The link shows catalogue row `not-found-or-no-access`, "Example not available", after one request with no retry (A6) | `deleted.back` goes to the list |
| V2 | The colleague, after the share | 200 | - | set-piece-project@cefd8de services/sample/src/routes/example.ts:28-46; set-piece-project@cefd8de services/sample/src/authz/model.fga:11 | In their list on the next load. The row and the detail page are marked `viewer.label` and the detail page has no change actions. Normally at once; if the direct grant failed, a little later through the outbox. | Read; go back to the list |
| V3 | The colleague, after access is removed | 403 | forbidden | set-piece-project@cefd8de services/sample/test/share.test.ts:161-168; chassis-authz@0.12.1 dist/check.js:90 | Gone from their next list load. An open detail page shows `not-found-or-no-access` on its next read or reload (A5). | `deleted.back` goes to the list |

Not branches: 400 `idempotency-key-required` or `bad-request` (a missing or malformed key, chassis-http `idempotency.js:77-83`) is an app bug and shows its catalogue row.

`viewer.label` is in `design/share-by-name.md` and `deleted.back` in `design/flow-conflict.md`. "Example not available" is the catalogue's title for `not-found-or-no-access` (review X-13).
