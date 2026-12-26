# Screens and their states

Every screen in the spec's inventory (https://claude.ai/artifact/CZMCrnPkkzx89gpjKYcTGw, "Design plan", screen inventory), what it shows, and every state it can be in (OP-420, design plan step 1). Behaviour only, no looks.

How to read it:

- One section per inventory screen, in the spec's order. The State cell holds only the state's name; notes go in "When".
- Rows marked "(not in the spec's inventory)" are states or dialogs the code or another plan makes real. "When" names the fact.
- Words are not owned here. Messages come from `design/message-catalogue.md` (T4-03, OP-425), and the conflict, deleted, share and unshare words from the flow files (T4-02, OP-424). Where this file quotes a string, the review's interface contract already fixed it. This file owns Profile's copy failed line and the table "Words for Home, the list and the detail" at the end (OP-434, proposed and not yet approved by Harry).
- Code facts are from set-piece-project `main` (`services/sample/src/routes/example.ts`, `services/sample/src/authz/model.fga`) and chassis `main`.
- Routes and the navigation are in `design/site-map.md`.

## Shell

Shows the navigation (Examples live; Floors, Projects and Library "Coming later"), the person menu, the organisation name and the build stamp, around every page except Signed out.

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Signed in | `/auth/me` answered 200 | The shell with the person's name and the organisation name | Use the navigation and the person menu | T3-02, T3-04 |
| Session lapsing | Not shown in the alpha. AF-02 and A8 say the next action leads to sign-in, so there is no timer or banner (T3-04). The lapsed case is the 401 row under System states | Nothing until the next action | Nothing | T3-04 |
| Offline | The browser cannot reach the helper. Same condition as "No connection" under System states, catalogue key `no-connection` | An offline indicator in the shell; the page keeps what it showed | Retry; typed input is kept | T3-09 |
| Loading | (not in the spec's inventory) Before `/auth/me` answers on first load | The shell frame with no name or organisation yet | Wait | T3-04 |
| Name or organisation missing | (not in the spec's inventory) `/auth/me` returns `name`, `email` or `organisation` as `null` (the ID token carries no name or email today; review "Every fact checks out") | Person menu labelled with the email, or "Your account" if both are missing; no organisation name | Everything as usual, unless the account is not set up (last row) | T3-04 |
| Sign-in stalled | (not in the spec's inventory) T3-04's loop guard: sign-in returned to the app but `/auth/me` still answers 401 | Catalogue key `sign-in-stalled` | Sign in again | T3-04 |
| Account not set up | (not in the spec's inventory; People and access plan, 1.8) Any API call answers `no-organization`: the person signed in, but is in no organisation. Home and Profile make no API call, so when `/auth/me` returns `organisation` as `null` the app reads the examples list once on load to find out | A page in place of the shell, with no navigation, because nothing in it would work: catalogue row `no-organization` with its title as the page heading, the contact line when a contact is set, and the details line | Sign out (words `action.sign-out`), which ends on Signed out | Plan 1.8 |

## Home

Shows a welcome, a link to Examples, and what the alpha can and cannot do (it covers examples only; Floors, Projects and Library are coming later).

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Default | Any signed-in visit to `/` | Welcome, the link and the can and cannot list | Go to Examples | T3-02 |

## Examples list

Shows, at `/examples`, each example the person can read with its name and access (Owner or Viewer), a Create button, and a note that only the latest 50 show. A filter above the list has two choices, `examples.filter.all` (chosen on arrival) and `examples.filter.shared`, in a group named `examples.filter` for a screen reader. Shared with me shows the examples the person can read but doesn't own. It picks from the rows the list holds, at most 50; the API is not asked again. The filter shows in every state (plan 2.12).

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Loading | `GET /v1/examples` has not answered | A loading placeholder in place of the list | Wait | T3-05 |
| Empty | `examples.filter.all` is chosen and the list answered `[]`: the person owns nothing and nothing is shared with them | An empty state saying there are no examples yet | Create | T3-05 |
| List | `examples.filter.all` is chosen and the list answered one or more rows, at most 50, ordered by id descending, which is newest first because ids are `uuidv7()` (`example.ts:48-69`, `migrations/0001_init.sql`); past OpenFGA's list limit the newest can be missing | One row per example: name, then "Owner" or "Viewer" from the `access` field (T1-02, B5); the latest-50 note | Open a row; Create | T3-05 |
| Shared with me | (not in the spec's inventory) `examples.filter.shared` is chosen and some rows are shared | Those rows, each marked `access.viewer`, then `examples.shared.cap` | Open a row; show all; Create | Plan 2.12 |
| Nothing shared | (not in the spec's inventory) `examples.filter.shared` is chosen, no row is shared, and the list held fewer than 50 | `examples.shared.empty.title`, `examples.shared.empty.body` | Show all; Create | Plan 2.12 |
| None shared in the latest 50 | (not in the spec's inventory) `examples.filter.shared` is chosen, no row is shared, and the list held 50, so older ones may be. Never "Nothing shared" | `examples.shared.none-in-50.title`, `examples.shared.none-in-50.body` | Show all; Create | Plan 2.12 |
| Error | The list failed: any status the catalogue covers, or no connection. With either filter choice, as with Loading | The catalogue message for the code, in place of the list | Retry when the Problem is `retryable` | T3-05, T3-09 |

## Create

A dialog on the list with one Name field. Saving creates the example and opens it.

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Typing | The dialog is open and the name is 1 to 200 characters | The Name field and Create | Create; cancel | T3-06 |
| Invalid | The name is empty or over 200 characters (`example.ts:14`), checked before sending; or the service answers 400 `validation-failed` with a pointer to `name` | The field error next to Name | Fix the name | T3-06 |
| Saving | The create is in flight | Create shows busy and cannot fire again (AF-25); one Idempotency-Key for this click (AF-21) | Wait | T3-06 |
| Failed and retry | The create failed with a retryable Problem, timed out or lost the connection; a 409 is waited out and retried by the client (AF-21) | The catalogue message; the typed name kept | Retry, which reuses the same key, so one click makes one example (A3) | T3-06, T3-09 |

## Example detail

Shows, at `/examples/:id`, the example's name, version and the person's access, with Rename, Delete, Share and Remove access for someone who may change and share it. The viewers list is not built (B6 deferred, review X-10).

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Loading | `GET /v1/examples/{id}` has not answered | A loading placeholder | Wait | T3-05 |
| Owner | The read answered with `access.change` and `access.share` true. The `access` field comes with T1-02 (B5); it is not on `main` yet. Only the owner has `can_change` and `can_share` (`model.fga`) | Name as the page heading, version, "Owner", and Rename, Delete, Share, Remove access | Any of the four | T3-05, T3-06, T3-08 |
| Viewer | The read answered with both `access` flags false (T1-02); a viewer has `can_read` only (`model.fga`) | Name, version, "Viewer"; no change actions at all, not greyed ones | Read; go back to the list | T3-05 |
| Not found or no access | The read answered 400 (malformed id, `validation-failed`, before any check: `example.ts:12`, `:34`), 403 or 404. One request, no retry (A6, AF-24) | Catalogue key `not-found-or-no-access`, title "Example not available" (review X-13) | Go to the list | T3-05, T3-09 |
| Conflict | A rename, delete, share or unshare answered 412: the example changed since it was read. Share and unshare change the version too (`example.ts:176`, `:207`) | The conflict panel, heading "This example changed", the current name and version, and the person's change kept (flow file, T4-02) | Apply my change or Discard my change, and the per-action buttons in review X-2 | T3-07 |
| Deleted | A change answered 404 because the row is gone (`requireStored` answers 404 before any version check), or the refetch after a 412 answered 404 | Heading "This example was deleted" (flow file, T4-02) | Go to the list | T3-07 |
| Rename dialog | (not in the spec's inventory) AF-13. States: typing, invalid (as Create), saving, failed (catalogue message, name kept, retry reuses the key) | The Name field with the current name, Save | Save; cancel | T3-06 |
| Delete confirmation | (not in the spec's inventory) AF-13: "delete asks to confirm". States: confirm, saving, failed | A confirmation naming the example; Delete | Delete; cancel | T3-06 |
| Remove access dialog | (not in the spec's inventory) AF-15. Person id field. States: valid, invalid id, saving, failed. A failed revoke stores nothing (`example.ts:203`) | On failure, flow key `unshare.failed`; on success, flow key `unshare.done` | Remove access; retry, which reuses the key; cancel | T3-08 |

## Share

A dialog on the detail page with a Person id field and a hint to copy the id from the colleague's Profile page. Share takes a raw person id; there is no lookup by name (`example.ts:154`, `:168`). Plan 2.11 replaces this dialog and Remove access with the one in `design/share-by-name.md`.

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Valid | The field holds a lowercase UUID | The field and Share | Share; cancel | T3-08 |
| Invalid id | The field is empty or not a UUID, checked before sending; or the service answers 400 `validation-failed` with pointer `/user` | The field error next to Person id | Fix the id | T3-08 |
| Saving | The share is in flight | Share shows busy and cannot fire again | Wait | T3-08 |
| Failed | The share failed: a retryable Problem, no connection, or 412 (goes to Conflict) | The catalogue message; the id kept | Retry, which reuses the key; cancel | T3-08, T3-09 |

On success the dialog closes and shows flow key `share.done`.

## Profile

Shows, at `/me`, the person's name, email and person id, a copy button for the id, and Sign out (AF-06).

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Default | Any signed-in visit to `/me` | Name, email, person id (test id `person-id`), copy button (`copy-person-id`), Sign out | Copy the id; sign out | T3-04 |
| Email missing | (not in the spec's inventory) `/auth/me` returns `email` or `name` as `null` | The missing line is left out | As Default | T3-04 |
| Copy failed | (not in the spec's inventory) The browser refused clipboard access | In `copy-status`: "Couldn't copy. Select the id and copy it yourself." | Select and copy by hand | T3-04 |

## Signed out

Shows, at `/signed-out`, outside the shell, that the person is signed out and a "Sign in again" link.

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| Default | After Sign out, the post-logout redirect from Keycloak | "You are signed out" and "Sign in again" | Sign in again, which goes to `/` | T3-04 |
| Sign-in failed | (not in the spec's inventory) The callback refused the code or the ID token (400), or Keycloak could not be reached (503). Served by the helper, not the app: a small HTML page with no script (review X-6) | The title and body of catalogue row `sign-in-failed` or `unavailable`, the contact line when a contact is set (plan 1.10), and a link to `/auth/login` | Sign in again | T2-03 |

## System states

One state for each status and for no connection. Overlay or page as the catalogue says; words and actions are the catalogue's (T4-03). "Input kept" means a form's typed input survives.

| State | When | What the person sees | What they can do | Built by |
|---|---|---|---|---|
| 401 | The session has lapsed and the helper's one refresh failed (`unauthenticated`) | Catalogue row; input kept as a draft | Sign in, then back to the same page (A8) | T3-04, T3-09 |
| 403 | A refused change (`forbidden`), or the helper's CSRF or Origin check. A refused read shows Not found or no access instead | Catalogue row | Go back; never retried automatically (AF-24) | T3-09 |
| 404 | An unknown API route (`not-found`). A missing example on a read shows Not found or no access; on a change, Deleted | Catalogue row | Go back | T3-09 |
| 429 | Kong's rate limit (600 a minute per client address) | Catalogue row `status:429`; input kept | Retry after the wait | T3-09 |
| 500 | An unexpected service failure | Catalogue row; input kept | Retry only if `retryable` | T3-09 |
| 503 | A dependency is down: OpenFGA (`authz-unavailable`, "Temporarily unavailable", A7), or the helper's forward (`unavailable`) | Catalogue row; input kept | Retry | T3-09 |
| 504 | The time budget was spent (`deadline-exceeded`) or the helper timed out (`gateway-timeout`) | Catalogue row; input kept | Retry when `retryable` | T3-09 |
| No connection | The browser cannot reach the helper. Same condition as the shell's Offline | Catalogue row `no-connection`; input kept | Retry | T3-09 |
| App error | (not in the spec's inventory) A screen throws while it renders: the top-level error boundary (OP-435 scope) | Catalogue row `app-error`, or the failed call's row when the error is one, and a bug-report block: build stamp, code and `instance` | Copy the block into a bug report | T3-09 |

## Words for Home, the list and the detail

Proposed by T3-05 (OP-434), because no other design file had words for these. T3-06 (OP-437) added the rows from `create.heading` down, for the create, rename and delete dialogs; a server field error on Name shows the body of catalogue row `validation-failed`. T3-04 (OP-433) added the rows from `shell.account` down, for the person menu, Profile and Signed out, taking the words already quoted in this file and `site-map.md`. T3-09 (OP-435) added `details.build`, the build stamp line of the error boundary's bug-report block. OP-458 added `shell.skip`, the skip link that is the first Tab stop on every shell page. OP-457 added `page.title`, the document title of every page, where `{page}` is the page's heading. The People and access plan's 1.7 added `contact.help`, where `{contact}` is the operator's contact setting (`design/sign-in-pages.md`, Contact); `design/message-catalogue.md` says which messages show it. The same plan's 2.12 added the rows from `examples.filter` to `examples.shared.none-in-50.body`, for the "Shared with me" filter. Harry has not approved them yet, except `contact.help` (26 Dec 2026, with `design/sign-in-pages.md`): change them here, and `web/test/messages.test.ts` makes the app follow. Errors use `design/message-catalogue.md`; the not-found state is its row `not-found-or-no-access`.

| key | words |
|---|---|
| home.heading | Welcome to the Setpiece alpha |
| home.examples-link | Go to your examples |
| home.can.heading | What you can do |
| home.can.1 | Create, open, rename and delete examples |
| home.can.2 | Share an example with a colleague, and take that access away |
| home.cannot.heading | Not in the alpha |
| home.cannot.1 | Floors, Projects and Library are coming later |
| examples.heading | Examples |
| examples.loading | Loading your examples |
| examples.empty.title | No examples yet |
| examples.empty.body | Examples you create, or that are shared with you, show here. |
| examples.cap | Only your latest 50 examples show. |
| examples.filter | Show |
| examples.filter.all | All examples |
| examples.filter.shared | Shared with me |
| examples.shared.empty.title | Nothing is shared with you |
| examples.shared.empty.body | When a colleague shares an example with you, it shows here. |
| examples.shared.cap | Only examples among your latest 50 show. |
| examples.shared.none-in-50.title | Nothing in your latest 50 examples is shared with you |
| examples.shared.none-in-50.body | Older examples may be shared with you, but they don't show here. |
| example.loading | Loading the example |
| example.version | Version {version} |
| access.owner | Owner |
| access.viewer | Viewer |
| action.retry | Try again |
| action.to-list | Back to your examples |
| details.code | Code: {code} |
| details.instance | Reference: {instance} |
| create.heading | Create an example |
| rename.heading | Rename this example |
| delete.heading | Delete this example? |
| delete.body | "{name}" will be deleted, for you and anyone it is shared with. This can't be undone. |
| field.name | Name |
| field.name.required | Enter a name. |
| field.name.too-long | Use {max} characters or fewer. |
| action.create | Create |
| action.rename | Rename |
| action.save | Save |
| action.delete | Delete |
| action.cancel | Cancel |
| action.busy | Saving |
| shell.account | Your account |
| menu.profile | Profile |
| action.sign-out | Sign out |
| action.sign-in-again | Sign in again |
| signed-out.heading | You are signed out |
| me.heading | Profile |
| me.name | Name |
| me.email | Email |
| me.person-id | Person id |
| me.person-id.hint | Colleagues paste this id to share an example with you. |
| action.copy | Copy |
| me.copied | Copied |
| me.copy-failed | Couldn't copy. Select the id and copy it yourself. |
| details.build | Build: {build} |
| shell.skip | Skip to content |
| page.title | {page} · Setpiece alpha |
| contact.help | Need help? Contact {contact}. |
