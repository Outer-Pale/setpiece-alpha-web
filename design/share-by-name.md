# Share by name

The words and states of the Share dialog (People and access plan, 2.9; built by 2.11). The "Shared with me" filter on the list is in `design/screens.md`, Examples list. Behaviour and words only, no looks. **Proposed: Harry has not approved these words yet.** Change them here first: `web/test/messages.test.ts` makes the app follow the Words table. `design/flow-share.md` has the server facts and what the colleague sees.

## What it does

- The owner searches for a colleague by name. Nobody copies or pastes a person id.
- One dialog, opened with `share.submit` on the example's page, does both jobs: search and share on top, the list of who has access underneath.
- The dialog stays open after a share or a removal, so the owner sees the result in the list. `share.close` closes it.
- Only the owner sees the list; the server refuses anyone else (plan 2.7; Harry, 25 Dec 2026). A viewer has no Share button, so no viewer meets the dialog.
- A list that failed to load always says so. It never looks empty, because an empty list reads as "nobody has access".

## Rules for every state

- **`{person}`** is the person's name; with no name, their email; with neither, or when names can't be loaded, their person id. When two colleagues have the same name, shown or not, it is the name with the email in brackets, or with the id when there is no email.
- **Under a name**, in results and in the list, the email shows, so two people with one name can be told apart. With no email, the id shows only when a colleague has the same name.
- **Codes.** A failure not named below shows its row in `design/message-catalogue.md`, inside the dialog. `unauthenticated`, `no-organization` and no permission to read the example keep the behaviour they have everywhere else.
- **Under every failure**: the details line and the contact line, by the catalogue's rules. `share.retry` for a share or a removal shows only when the answer allows a retry. For the two reads, the names and the list, it always shows, because reading again is always safe.
- **Load the list on every opening.** The list from the opening before never shows.
- **Closing while a change is in flight** doesn't stop it. If the dialog is opened again before the answer, it shows as busy, then the result shows. If the answer comes while the dialog is closed, no message shows later: the list does.
- **Reload the list** after every share and every removal, whether it worked, failed or timed out. While it reloads, the old rows stay. If the reload fails, "List failed" replaces them, because the old rows may now be wrong. The message about the share or removal stays.
- **A failed or timed-out removal keeps its row,** even when the reloaded list no longer has the person, and even after the dialog is closed and opened again on the same page. The answer doesn't say whether the removal happened, so the app never drops the person quietly: sending it again settles it. The row goes once a removal answers 200, or a share with them does and the list shows them again. While it is kept, `holders.none` never shows. If the list fails (L4), it is hidden with the other rows and comes back when the list loads. A 412 doesn't keep the row: the list decides. Leaving or reloading the page loses it, which words can't fix.
- **One change at a time.** While a share or a removal is in flight, neither `share.submit` nor any `holders.remove` or `unshare.submit` can fire. Each change moves the version, so the next one is sent with the version the last answer gave. Otherwise the owner's own click would come back as "This example changed".
- **One result message at a time.** Starting a share or a removal clears the message of the one before. `share.done.later` also goes as soon as a loaded list has the person.
- **Keys.** Sending the same share or removal again after a failure or a timeout, by `share.retry` or by its own button, uses the same key and the same `If-Match`. Closing the dialog ends that: what is sent after opening it again is a new change, with a new key and the version on the page. A 409 `idempotency-in-progress` stays busy: the app waits and sends again.
- **Finding people.** The app reads every colleague's name once the dialog opens and searches them itself, so what is typed never leaves the browser. Capitals and accents don't matter. A person matches when every word typed is in their name, or when their email starts with what was typed.
- **Keyboard.** Everything works by keyboard alone. The dialog opens on the field; choosing a person goes back to it; `holders.remove` goes to `unshare.keep`, which goes back to `holders.remove`; a removal that ends goes to `holders.heading`.
- **Announcements.** The number of results, every success and every failure is announced to a screen reader when it appears.

## Search and share

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| N1 | Start | The dialog opens | `share.heading`, the field `share.search`, its hint `share.search.hint` | Type; `share.close` |
| N2 | Looking | Something is typed and names are being fetched | `share.search.loading` | Keep typing |
| N3 | Results | One or more active colleagues match | One row per person, and `share.results.one` or `share.results.many` for a screen reader | Choose a person |
| N4 | Too many | More than 6 people match, or nobody matches but the names came back cut short, so N5 would be a guess | The first 6 rows, as N3, with `share.results.more` under them. With no match, only `share.results.more` | Type more, or choose |
| N5 | Nobody | All the names answered and nobody matches | `share.none.title`, `share.none.body` | Change the name |
| N6 | Already has access | A result is in the loaded list of who has access, or is the signed-in owner, whom the app knows even with no list. A person whose row is only kept after a failed removal doesn't count, and can be chosen | The row says `share.results.has-access`, or `share.results.you` for the owner, and can't be chosen | Choose someone else |
| N7 | Names can't be loaded | Any failure to fetch names: the people service or Keycloak is down, a timeout, no connection | `share.names-failed.title`, `share.names-failed.body` in place of the results. Never N5: nobody was looked for. The list goes to L5 | `share.retry` fetches names again, for the search and the list together |
| N8 | Chosen | A person was chosen | `{person}` in the field. Changing the text clears the choice | `share.submit` |
| N9 | Nobody chosen | `share.submit` with no person chosen. Nothing is sent | `share.choose` under the field | Choose a person |
| N10 | Sharing | The share is in flight | `share.busy` on the button, which can't fire again | Wait |
| N11 | Shared | 200 | `share.done`. The field empties, the list reloads and the page shows the new version | Search again; `share.close` |
| N12 | Shared, not listed yet | As N11, but the reloaded list is complete and doesn't have the person: the direct grant failed and the outbox brings it later (`design/flow-share.md`, "What the server does") | `share.done`, then `share.done.later`. When the list is cut short (L7) or failed (L4), or shows their kept row, only `share.done`: the person may be on it | Close; open Share again later |
| N13 | Not an active colleague | The service refuses the person (plan 2.8): turned off after the search, or never in the organisation. A 400 that points at `/user` | `share.refused.title`, `share.refused.body`. The choice is cleared | Choose someone else |
| N14 | Failed | The share or its checks could not be made: `unavailable` when the people service is down, `authz-unavailable`, `status:429`, no connection | The catalogue row. The choice stays | `share.retry` |
| N15 | Timed out | `deadline-exceeded` | The catalogue row. It says to check first; the reloaded list is the check | `share.submit` again when the list doesn't have them; there is no `share.retry` |
| N16 | Example changed | 412 | `conflict.heading`, `conflict.body.share`, with `{person}` for `{id}`. The choice stays | `conflict.shareAnyway`; `conflict.cancel`, which sends nothing, closes the panel and leaves the dialog open |
| N17 | Example deleted | 404 on a share or a removal, or on reading the example again after a 412 | The Deleted state (`design/flow-conflict.md`, C6 and C7) | `deleted.back` |
| N18 | Example gone, found by the list | 404 on loading the list | Catalogue row `not-found-or-no-access` in place of the page, as for any other read of the example | As the catalogue row says |

## Who has access

Under the heading `holders.heading`. The owner's row comes first.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| L1 | Loading | The list has not answered, or it has but the names have neither answered nor failed yet. Ids never flash up first | `holders.loading` | Search and share meanwhile |
| L2 | List | The list and the names answered | One row per person. The owner's row: `holders.you` and `access.owner`, with no button. Every other row: `{person}`, `viewer.label` and the button `holders.remove`, named `holders.remove.label` for a screen reader | Remove someone |
| L3 | Only the owner | The list answered and holds nobody but the owner, and no row is kept after a failed removal | The owner's row, then `holders.none` | Search and share |
| L4 | List failed | Any failure to load the list but N18, a 403 included | `holders.failed.title`, `holders.failed.body`. No rows, and never `holders.none` | `share.retry` loads the list again. Searching and sharing still work |
| L5 | Names can't be loaded | The list answered, but names failed (N7) or came back cut short, so an unknown id proves nothing | Every person whose name is missing by id, the owner's row still first and marked by `holders.you`, and `holders.ids` above the rows | Removing still works, by id |
| L6 | Not an active colleague | Names answered, and this person isn't among the active colleagues: they left, or the example was shared with a made-up id before plan 2.8 | The id and `holders.inactive`, in place of a name. Only when the service answered about this very id; a cut-short answer is L5 | Remove them |
| L7 | Cut short | The service says the list holds more people than it returned | `holders.more` under the rows. `holders.none` never shows | Remove someone |
| L8 | Asking | `holders.remove` was pressed. Nothing is sent yet | In that row: `unshare.ask` | `unshare.submit`; `unshare.keep` |
| L9 | Removing | The removal is in flight | `unshare.busy` on the button, which can't fire again | Wait |
| L10 | Removed | 200 | `unshare.done`. The list reloads and the page shows the new version | Carry on; `share.close` |
| L11 | Removal failed | 503 `authz-unavailable`. The colleague may already have lost access (`design/flow-share.md`, "What the server does"), or may be gone from the list and still have it | `unshare.failed` above the list. Their row stays | `share.retry` |
| L12 | Removal timed out | `deadline-exceeded`. As L11, the list can't settle whether they still have access | `unshare.failed` above the list. Their row stays | `holders.remove` again, once the list has loaded; there is no `share.retry` |
| L13 | Removal refused, or any other failure | `revoke-refused` and the rest | The catalogue row, above the list | As the catalogue row says |
| L14 | Example changed | 412 | `conflict.heading`, `conflict.body.unshare`, with `{person}` for `{id}` | `conflict.removeAnyway`; `conflict.cancel`, as N16 |

The list and the names can fail separately, so L4 and N7 can show together, each with its own `share.retry`.

Removing asks first (L8) because it takes effect at once, and because sharing again needs names, which may be down.

## Words

| Key | Text | Against today's words |
|---|---|---|
| `share.heading` | Share this example | same |
| `share.search` | Find a colleague | new |
| `share.search.hint` | Type their name. | new |
| `share.search.loading` | Looking for colleagues | new |
| `share.results.one` | 1 person found | new |
| `share.results.many` | {count} people found | new |
| `share.results.more` | More people match. Type more of the name. | new |
| `share.results.has-access` | Has access | new |
| `share.results.you` | You | new |
| `share.none.title` | Nobody found for "{query}" | new |
| `share.none.body` | Check the spelling. Only people with an active account in your organisation show here. | new |
| `share.names-failed.title` | Names can't be loaded | new |
| `share.names-failed.body` | You can't share with anyone new until they load. People who already have access keep it. | new |
| `share.choose` | Choose a person from the results. | new |
| `share.submit` | Share | same |
| `share.busy` | Sharing | new |
| `share.done` | Shared with {person}. | changed: "They can open it now" is not always true (N12) |
| `share.done.later` | They aren't in the list yet. It can take a few minutes. | new |
| `share.refused.title` | Not shared with {person} | new |
| `share.refused.body` | They don't have an active account in your organisation. | new |
| `share.retry` | Retry | same |
| `share.close` | Close | new |
| `holders.heading` | Who has access | new |
| `holders.loading` | Loading who has access | new |
| `holders.you` | {person} (you) | new |
| `holders.none` | Nobody else has access. | new |
| `holders.failed.title` | The list of who has access can't be loaded | new |
| `holders.failed.body` | People may still have access, even though none show here. | new |
| `holders.ids` | Some names can't be loaded, so those people show by their person id. You can still remove access. | new |
| `holders.inactive` | Not an active colleague | new |
| `holders.more` | More people have access than show here. | new |
| `holders.remove` | Remove | new |
| `holders.remove.label` | Remove {person}'s access | new |
| `unshare.ask` | Remove {person}'s access? They won't be able to open this example. | new |
| `unshare.submit` | Remove access | same |
| `unshare.keep` | Keep access | new |
| `unshare.busy` | Removing | new |
| `unshare.done` | {person} no longer has access. | same, with a name for the id |
| `unshare.failed` | Removing {person}'s access didn't finish. They may or may not still have it. | changed: "Nothing was changed" can be false (L11), and the list beside it would show so |
| `viewer.label` | Viewer | same |

`access.owner` is in `design/screens.md`; the `conflict.*` and `deleted.*` words are in `design/flow-conflict.md`. `{query}` is what the person typed, trimmed.
