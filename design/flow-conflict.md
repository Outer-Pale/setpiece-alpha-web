# Flow: edit conflict

What the person sees and can do when a change to an example is made against a version that is no longer current, or against an example that is gone (OP-424, design plan step 2, AF-20, A2, journey 4). Behaviour and words only, no looks. Screen states are in `design/screens.md` (Example detail: Conflict, Deleted). T3-07 (OP-440) builds it, wired into rename, delete, share and remove access.

How to read it:

- **Steps** is the happy path of journey 4. **Branches** has one row per branch: Status and Code are what the server answers to trigger it, and Source is where that answer comes from. **Words** holds every heading, body line and button label this flow owns; its keys are the string names T3-07 uses.
- Sources are pinned: `set-piece-project@cefd8de` is the commit in `contracts/SOURCE`, and `chassis-*@0.12.1` is the published package that commit's catalog uses (`pnpm-workspace.yaml`), cited by its built `dist/` file. The route code decides the order of the calls; the chassis decides the statuses and codes.
- A branch with its own Words keys uses them. A branch that names only a Problem code uses that code's row in `design/message-catalogue.md` (T4-03, OP-425). Flow words win inside this flow's panel (T4 review, decision 3).

## What the server does

- Every change sends `If-Match` with the version the person started from. Rename, delete and share read it first (`example.ts:85`, `:112`, `:172`); remove access reads it inside the revoke, after the `Idempotency-Key` check and before any call to permissions (chassis-authz `revoke.js:120`, compared with the stored version at `:121-126`).
- Rename, delete and share check the row exists before the permission check, so a gone example answers 404 with no check (`example.ts:86`, `:113`, `:173`; chassis-authz `stored.js:24-26`). Remove access does the same (`example.ts:202`).
- In the transaction, a version that no longer matches answers 412 if the row is still there and 404 if it went meanwhile (chassis-db `change.js:65-68`).
- A 412 carries only status, code and `retryable`: no current name or version (chassis-http `error-handler.js:21-22`). So the app reads the example again to show what it is now.
- Share and remove access move the version too (`example.ts:176`, `:207`), so the heading says "changed", never "renamed".
- A failed change stores nothing and leaves its `Idempotency-Key` free: a failure before the transaction never claims the key, and a failure inside it rolls the claim back with everything else (chassis-http `idempotency.js:100`; only a 2xx is kept, `:123-126`). So "Apply my change" and the other "anyway" buttons are new attempts with a new key and the refetched version, and they are safe.
- Every 2xx on rename, share and remove access carries the new ETag (`example.ts:93`, `:180`, `:210`), and the next change sends it. Delete returns none and ends on the list.
- An open edit keeps the version it started from. A background refetch while the person types does not move it, so a conflict is never hidden (T3-07 plan, Assessment 1).

## Steps (journey 4, stale rename)

1. Alice opens an example in two tabs. Both show version 2.
2. In tab 1 she renames it to "Plan A" and saves. It is now version 3.
3. In tab 2, still on version 2, she renames it to "Plan B" and saves. The server answers 412.
4. Tab 2 reads the example again and shows the conflict panel: heading "This example changed", the current name "Plan A" and version 3. The Name field still holds "Plan B".
5. She presses "Apply my change". Tab 2 sends the rename again with version 3 and a new key. The example is now "Plan B", version 4.

## Branches

| Id | When | Status | Code | Source | What the person sees | Choices |
|---|---|---|---|---|---|---|
| C1 | A rename is saved against an old version | 412 | precondition-failed | set-piece-project@cefd8de services/sample/src/routes/example.ts:90; chassis-db@0.12.1 dist/change.js:3-5 | The app reads the example again. Conflict panel: `conflict.heading`, `conflict.body.rename` with the current name and version. The Name field keeps the person's text. | `conflict.apply` sends the rename again with the refetched version and a new key. `conflict.discard` sends nothing, puts the current name in the field and closes the panel. |
| C2 | "Apply my change" is stale again, because someone changed it once more | 412 | precondition-failed | chassis-db@0.12.1 dist/change.js:3-5 | C1 again with the newer name and version. There is no limit on rounds. | As C1 |
| C3 | A delete is confirmed against an old version | 412 | precondition-failed | set-piece-project@cefd8de services/sample/src/routes/example.ts:116; chassis-db@0.12.1 dist/change.js:3-5 | The app reads the example again. `conflict.heading`, `conflict.body.delete` with the current name and version. | `conflict.deleteAnyway` deletes with the refetched version and a new key. `conflict.keep` closes the panel and shows the example as it is now. |
| C4 | A share is sent against an old version | 412 | precondition-failed | set-piece-project@cefd8de services/sample/src/routes/example.ts:176; chassis-db@0.12.1 dist/change.js:3-5 | The app reads the example again. In the Share dialog: `conflict.heading`, `conflict.body.share`. The person stays chosen. | `conflict.shareAnyway` shares with the refetched version and a new key. `conflict.cancel` closes the panel and leaves the dialog open. |
| C5 | Remove access is sent against an old version. Normally the 412 comes before the revoke is sent, so nothing changed (`share.test.ts:106-113`). In a race, someone changes the example after the revoke went through and the transaction answers 412 instead (`example.ts:207`); the app cannot tell the two apart, so the body claims neither | 412 | precondition-failed | set-piece-project@cefd8de services/sample/src/routes/example.ts:203; chassis-authz@0.12.1 dist/revoke.js:124-126; set-piece-project@cefd8de services/sample/src/routes/example.ts:207; chassis-db@0.12.1 dist/change.js:3-5 | The app reads the example again. In the Share dialog, above the list of who has access: `conflict.heading`, `conflict.body.unshare`. | `conflict.removeAnyway` sends it again with the refetched version and a new key. `conflict.cancel` closes the panel and leaves the dialog open. |
| C6 | The read after C1 to C5 finds no example: it was deleted meanwhile | 404 | not-found | set-piece-project@cefd8de services/sample/src/routes/example.ts:38; chassis-authz@0.12.1 dist/stored.js:24-26 | The Deleted state: `deleted.heading`, `deleted.body`. After a rename, the person's text is shown read-only under `deleted.yourText` so they can copy it. | `deleted.back` goes to the list. |
| C7 | The change itself finds no example: rename, delete or share (before any check), remove access (before the revoke), or a row gone between the check and the transaction | 404 | not-found | chassis-authz@0.12.1 dist/stored.js:24-26; chassis-db@0.12.1 dist/change.js:17-19; chassis-db@0.12.1 dist/change.js:65-68 | The Deleted state, as C6, with no extra read of the example | As C6 |
| C8 | A change is sent with no `If-Match`. A bug in the app; the person should never see it | 428 | precondition-required | set-piece-project@cefd8de services/sample/src/routes/example.ts:85; chassis-http@0.12.1 dist/etag.js:13-14 | Catalogue row `precondition-required`. Never the conflict panel. | As the catalogue row says |

Not branches of this flow:

- A malformed `If-Match` is also 412 `precondition-failed` (chassis-http `etag.js:15-17`). The app always sends the ETag it was given, so it is treated as C1 to C5.
- Any other failure of the change (503, 504, 429, no connection) is the dialog's own failed state with the catalogue row for its code. Sending it again reuses the key and the version, with or without a Retry button (`design/screens.md`, Example detail).
- A refused change, 403 `forbidden` on rename, delete, share or remove access (`example.ts:86`, `:113`, `:173`, `:202`; chassis-authz `check.js:90`). Not possible from the app, which shows a viewer no change actions; catalogue row `forbidden`.
- An app bug with the key: 400 `idempotency-key-required` or `bad-request`, or 409 and 422 (chassis-http `idempotency.js:89-93`): a 409 `idempotency-in-progress` stays busy and is sent again with the same key, and a 422 `idempotency-key-reused` shows its catalogue row (rename and delete take an optional key, `example.ts:80`, `:108`).
- A 404 while reading the page in the first place is "Example not available" (`not-found-or-no-access`), not Deleted (`design/screens.md`, Example detail).

## Words

| Key | Text |
|---|---|
| `conflict.heading` | This example changed |
| `conflict.body.rename` | It changed after you started. It is now called "{name}", version {version}. |
| `conflict.body.delete` | It is now called "{name}", version {version}. Delete it anyway? |
| `conflict.body.share` | It changed after you opened this. Share it with {id} anyway? |
| `conflict.body.unshare` | It changed after you opened this. Remove {id}'s access anyway? |
| `conflict.yourChange` | Your change |
| `conflict.apply` | Apply my change |
| `conflict.discard` | Discard my change |
| `conflict.deleteAnyway` | Delete anyway |
| `conflict.keep` | Keep it |
| `conflict.shareAnyway` | Share anyway |
| `conflict.removeAnyway` | Remove anyway |
| `conflict.cancel` | Cancel |
| `deleted.heading` | This example was deleted |
| `deleted.body` | It was deleted while you were working on it. |
| `deleted.yourText` | Your text |
| `deleted.back` | Back to examples |

`{name}`, `{version}` and `{id}` are filled from the refetched example and the person the change is about: `{id}` is `{person}` as `design/share-by-name.md` names them. `conflict.yourChange` labels the Name field inside the rename panel, so the person's text and the current name are never confused (R5 C1, C2).
