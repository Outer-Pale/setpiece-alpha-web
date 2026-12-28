# People admin

The words and states of Organisation settings (People, Invite, the person page, What they own, Transfer), My profile's Change password, and two-step sign-in (People and access plan, 3.7; built by 3.4, 3.6, 3.8, 3.9, 3.10 and 3.12). Behaviour and words only, no looks. **Proposed: Harry has not approved these words yet.** Change them here first; the build that uses a Words table adds it to `web/test/messages.test.ts`, so the app follows it.

Written before the services behind these screens. "What the words rely on" lists what each must do for the words to be true: if a build finds one false, change the words here.

## What it does

- An **admin** (the plan's Org admin) can invite people, deactivate and reactivate them, make and remove admins, send a password reset, and transfer what someone owns.
- An admin can't open an example that isn't shared with them. They see only its name and type, when transferring. They can't transfer anything to themselves (Harry, 28 Dec 2026).
- People are deactivated, never deleted. Only an invite that nobody has used can be taken back.
- There is always at least one admin, and every admin uses two-step sign-in.

## Where it is

- The person menu has `org.menu` between `menu.profile` and Sign out, for admins only. While the app doesn't know whether the person is an admin, the item is left out.
- People is at `/organisation/people` and a person at `/organisation/people/:id`. `/organisation` goes to People, the only section so far.
- Invite and Transfer are dialogs, with no route of their own.

## Rules for every state

- **`{person}`** is as in `design/share-by-name.md`: the name, else the email, else the id, with the email in brackets when two people have one name. `{email}` is their email address.
- **An admin's own row or page** uses the words ending in `.self` where there are any.
- **Codes.** A failure not named below shows its row in `design/message-catalogue.md`, in the dialog or above the page's content, with the details line and the contact line by the catalogue's rules. `unauthenticated` and `no-organization` keep the behaviour they have everywhere else. The catalogue's `forbidden` row never shows here, because it says to ask the example's owner: O2 and O3 take its place.
- **A list that failed to load says so.** It never looks empty.
- **Asking first.** Every change on the person page but sending the invite again asks first, in place. Nothing is sent before the person confirms. `ask.keep` closes the question.
- **One change at a time.** While a change is in flight, no other change button on the page can fire. Starting a change clears the message of the one before.
- **Reload after every change,** whether it worked, failed or timed out. What the person page shows comes from the reload, never from the button that was pressed.
- **Trying again is always safe.** Every people action can be repeated (the plan, "Two systems, one action"), so D9, D10 and I11 always offer `ask.retry`, which sends the same change with the same key, even when the reloaded page now shows the other button.
- **Keyboard.** Everything works by keyboard alone. A question opens on `ask.keep`, which goes back to the button that asked; a change that ends goes to its message.
- **Announcements.** The number of people found, every success and every failure is announced to a screen reader when it appears.

## Who can open it

These apply to every page at `/organisation` and to every change made there.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| O1 | Open | An admin, signed in with two steps | The page | |
| O2 | Not an admin | Refused with `forbidden`: a member who typed the address, or an admin removed a moment ago | `org.refused.title`, `org.refused.body` in place of the page. `org.menu` goes | `action.to-list` |
| O3 | Two-step needed | An admin whose session has no second step: they were made an admin after signing in, or haven't set it up. Its own code, so it is never O2 | `two-step.title`, `two-step.body` in place of the page | `two-step.submit`, which signs in again and comes back to this page |
| O4 | Still refused | O3 again straight after `two-step.submit` | `two-step.stalled.title`, `two-step.stalled.body`, and the contact line when a contact is set. Never a loop | `two-step.submit` |

## People

The heading is `org.heading`, with `people.heading` under it and the button `invite.open`. Active and invited people come first, then deactivated people, each in order of name.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| P1 | Loading | The list has not answered | `people.loading` | Wait |
| P2 | List | The whole list answered | One row per person: `{person}`, their email under a name, their status, and `people.admin` for an admin. The admin's own row says `people.you` | Open a person; search; `invite.open` |
| P3 | Only you | The list holds nobody but the admin | Their row, then `people.none` | `invite.open` |
| P4 | Searching | Something is typed in `people.search`. Matching is as in `design/share-by-name.md`, "Finding people", in the browser | The matching rows. `people.results.one` or `people.results.many` for a screen reader | Open a person |
| P5 | Nobody found | Nobody matches | `people.nobody.title`, `people.nobody.body` | Change the search |
| P6 | List failed | Any failure to load any part of the list, but O2 and O3 | `people.failed.title`, `people.failed.body`. No rows, and never `people.none` | `ask.retry`; `invite.open` still works |

| Status | When | What it says |
|---|---|---|
| Active | They can sign in | `status.active` |
| Invited | They were invited and haven't joined, and the newest link sent to them still works. Also when no email has gone yet (I5) | `status.invited` |
| Invite expired | The newest link sent to them ran out before they used it | `status.expired` |
| Deactivated | An admin deactivated them | `status.deactivated` |

## Invite

A dialog with `invite.first`, `invite.last` and `invite.email`, sent by `invite.submit`. All three are needed: colleagues find people by name, and Keycloak stops a person with half a name at their first sign-in to ask for the rest. The dialog stays open after an invite, for the next one.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| I1 | Start | The dialog opens | `invite.heading`, `invite.body`, the three fields | Type; `invite.close` |
| I2 | Not valid | A field is empty, or the email isn't one, before sending. Or the service answers 400 `validation-failed` for that field | Next to the field: `invite.first.required`, `invite.last.required`, `invite.email.required` or `invite.email.invalid`. A name that was typed but refused: `invite.name.invalid` | Fix it |
| I3 | Sending | The invite is in flight | `invite.busy` on the button, which can't fire again | Wait |
| I4 | Sent | The invite is stored and the mail server took the email | `invite.done`, `invite.done.body`. The fields empty and the list reloads, showing them as Invited | Invite someone else; `invite.close` |
| I5 | Stored, not sent | The person was added, but the mail server didn't take the email, or no email is set up | `invite.unsent.title`, `invite.unsent.body`, and the contact line when a contact is set. The list shows them as Invited | `ask.retry`, which sends it again |
| I6 | Already here | The email belongs to an active person in the organisation | `invite.exists.title`, `invite.exists.body`. What was typed stays | `invite.view`; change the email |
| I7 | Already invited | The email has an invite, expired or not | `invite.already.title`, `invite.already.body` | `invite.view`; change the email |
| I8 | Deactivated | The email belongs to a deactivated person | `invite.deactivated.title`, `invite.deactivated.body` | `invite.view`; change the email |
| I9 | Can't be used | The email belongs to an account outside the organisation. The words don't say so | `invite.taken.title`, `invite.taken.body`, and the contact line when a contact is set | Change the email |
| I10 | Failed | Any other failure | The catalogue row. What was typed stays | `ask.retry`, when the answer allows a retry |
| I11 | Timed out | `deadline-exceeded`: the invite may have gone | `invite.unsure`. The list reloads | `ask.retry`, which can't invite them twice |

`invite.view` opens that person's page.

## Person page

The heading is `{person}`. Under it: `person.email`, `person.status` with the status words above, and `people.admin` for an admin. What the page offers follows the status.

| Status | What it offers |
|---|---|
| Invited, Invite expired | `resend.submit`, `cancel.open` |
| Active | `reset.open` (not on the admin's own page: My profile has Change password), `admin.make.open` or `admin.remove.open`, `deactivate.open`, and What they own |
| Deactivated | `reactivate.open`, and What they own |

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| D1 | Loading | The person has not answered | `person.loading` | Wait |
| D2 | Failed | The person can't be loaded | The catalogue row | `ask.retry`; `person.back` |
| D3 | Not here | 404, on opening the page or on a change, or a 400 on opening it: the invite was cancelled, or the address is wrong | `person.gone.title`, `person.gone.body` in place of the page | `person.back` |
| D4 | The only admin | The list shows no other active admin | `last-admin.note` in place of `admin.remove.open` and `deactivate.open` | Make someone else an admin |
| D5 | Asking | A button ending in `.open` was pressed | The question in the table below | Its button; `ask.keep` |
| D6 | In flight | The change was sent | `ask.busy` on the button, which can't fire again | Wait |
| D7 | Done | The change worked | The done words in the table below | Carry on |
| D8 | Refused, the only admin | The service refused because no admin would be left. Usually D4 comes first; this is two admins acting at once | `last-admin.title`, `last-admin.note` | Make someone else an admin |
| D9 | Not finished | The change failed or timed out, `deadline-exceeded` included. Keycloak, the admin role and the record are changed one after another, so part of it may have happened | `change.failed.title`, `change.failed.body`, and the contact line when a contact is set | `ask.retry` |
| D10 | Email not sent | The mail server didn't take a reset or an invite, or no email is set up | `email.failed.title`, `email.failed.body`, for an invite also `email.failed.resend`, and the contact line when a contact is set | `ask.retry` |
| D11 | Already joined | An invite is sent again or cancelled after the person used it | `joined.title`, `joined.body`. The page reloads as Active | Carry on |

| Change | The question | Its button | When it is done |
|---|---|---|---|
| Send the invite again | None: it is sent at once, and the old link stops working | `resend.submit` | `resend.done` |
| Cancel the invite | `cancel.ask`, `cancel.body` | `cancel.submit` | Goes to People, with `cancel.done` above the list |
| Send a password reset | `reset.ask`, `reset.body`; for an admin also `reset.body.admin` | `reset.submit` | `reset.done` |
| Send a password reset, no email address | None: `reset.no-email` in place of `reset.open` | | |
| Make admin | `admin.make.ask`, `admin.make.body` | `admin.make.submit` | `admin.make.done`; when the reloaded page doesn't show it yet, also `admin.make.later` |
| Remove admin | `admin.remove.ask`, `admin.remove.body` | `admin.remove.submit` | `admin.remove.done` |
| Remove admin, yourself | `admin.remove.ask.self`, `admin.remove.body.self` | `admin.remove.submit` | O2 takes the page, with no other message |
| Deactivate | `deactivate.ask`, `deactivate.body`, `deactivate.body.owned` | `deactivate.submit` | `deactivate.done` |
| Deactivate, yourself | `deactivate.ask.self`, `deactivate.body.self` | `deactivate.submit` | Signs out, to Signed out |
| Reactivate | `reactivate.ask`, `reactivate.body`; when they are still marked as an admin, also `reactivate.body.admin` | `reactivate.submit` | `reactivate.done` |

A deactivated person who tries to sign in sees `accountDisabledMessage` (`design/sign-in-pages.md`).

## What they own

A section of the person page, for an active or deactivated person. Its heading is `own.heading`. On the admin's own page, `own.heading.self`, `own.note.self`, `own.none.self` and `transfer.body.self` take the place of the words without `.self`. It lists names and types and links to nothing.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| W1 | Loading | The list has not answered | `own.loading` | Use the rest of the page |
| W2 | List | The whole list answered | `own.note`, then one row per item: a tick box, its name and its type (`own.type.example`). Nothing is ticked | Tick some, or `own.all`; then `transfer.open` |
| W3 | Nothing | They own nothing | `own.none`. No buttons | |
| W4 | Failed | Any failure to load any part of the list | `own.failed.title`, `own.failed.body`. Never `own.none`. The rest of the page works | `ask.retry` |
| W5 | None ticked | `transfer.open` with nothing ticked. Nothing opens | `own.choose` next to the button | Tick some |

## Transfer

A dialog that moves the ticked items to one new owner. Finding the new owner works as the Share dialog's search does (`design/share-by-name.md`, N1 to N9), with that file's `share.search.hint`, `share.search.loading`, `share.results.one`, `share.results.many`, `share.results.more`, `share.none.*` and `share.choose`.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| T1 | Start | The dialog opens | `transfer.heading.one` or `transfer.heading.many`, the field `transfer.search` | Type; `transfer.close` |
| T2 | Can't be chosen | A result owns the items now, or is the admin | The row says `transfer.results.owner` or `transfer.results.you`, and can't be chosen | Choose someone else |
| T3 | Names can't be loaded | As N7 | `share.names-failed.title`, `transfer.names-failed.body` | `ask.retry`; `transfer.close` |
| T4 | Chosen | A person was chosen | `{new}` in the field, then `transfer.body`. This is the question: there is no second one | `transfer.submit`; `transfer.close` |
| T5 | Transferring | The transfer is in flight | `transfer.busy` on the button, which can't fire again. Closing the dialog doesn't stop it: What they own shows the result | Wait |
| T6 | All moved | Items moved and none is left, after one try or several | `transfer.done.one` or `transfer.done.many`, then `transfer.tell`. What they own reloads | `transfer.close` |
| T7 | Some moved | At least one item has moved to `{new}` in this dialog, in any try, and at least one is left | `transfer.partial.title`, `transfer.left` and the name of each item whose answer says it didn't move, but T9's. The new owner stays chosen | `transfer.retry`, which sends only the items left; `transfer.close` |
| T8 | None moved | Nothing has moved to `{new}` in this dialog, in any try, and at least one item is left | `transfer.failed.title`, `transfer.left` and their names, and the contact line when a contact is set | As T7 |
| T9 | Some already gone | An item's answer says it was deleted or is no longer theirs | `transfer.gone` and its name, after the words of T6, T7 or T8. It isn't counted as moved. When nothing has moved and none is left, `transfer.failed.title` and `transfer.gone` only | `transfer.close` |
| T10 | Not known | At least one item has no answer: the transfer timed out or the connection was lost. This comes before T6 to T9, which show only once every item has an answer; the reloaded list alone can't say whether an item moved or was deleted | `transfer.unsure.title`, `transfer.unsure.body` and the name of each item with no answer | `ask.retry`, which sends those items again to the same new owner. One that had already moved answers as moved; then T6, T7, T8 or T9 |
| T11 | New owner refused | The service says the new owner has no active account, so nothing in that request moved | `transfer.refused.title`, `transfer.refused.body`. The choice is cleared | Choose someone else |
| T12 | To yourself, refused | The service says the new owner is the admin. T2 normally stops it first | `transfer.self.title`, `transfer.self.body`. The choice is cleared | Choose someone else |

An item that changed while the dialog was open isn't a conflict to settle: the admin never saw its contents, so `transfer.retry` sends it with its present version.

## My profile

The Profile screen (`design/screens.md`), renamed My profile, with one new part: Change password. It opens Keycloak's page and comes back to `/me`.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| M1 | Default | Any visit to `/me` | Name, email and person id as today, then `password.heading`, `password.body` | `password.submit` |
| M2 | Going | `password.submit` was pressed | `password.busy` on the button | Wait |
| M3 | Asked to sign in | They signed in more than 5 minutes ago | Keycloak's password page, with `reauthenticate` (and then the code page, for an admin) | Sign in |
| M4 | New password | | Keycloak's New password page (`design/sign-in-pages.md`), with no message above the fields and with `doCancel` | Continue; cancel |
| M5 | Changed | Keycloak sends them back with `kc_action_status=success` | `password.done` | Carry on |
| M6 | Cancelled | They come back with `cancelled` | M1, with no message: they chose it | `password.submit` |
| M7 | Not changed | They come back with any other status | `password.failed.title`, `password.failed.body` | `password.submit` |

A sign-in that fails on the way back is the helper's page, as for any sign-in (`design/screens.md`, Signed out).

## Two-step sign-in

What an admin meets on Keycloak's pages. Read off Keycloak 26.8.2 running the platform's theme, then run again with the words below in it. Only the locked account's two keys weren't told apart from a wrong code, because the page shows the same words.

| Page | State | When | What the person sees |
|---|---|---|---|
| Set up | Default | After the password, when an admin has no second step yet | `loginTotpTitle`, `configureTotpMessage`, `loginTotpStep1` with the names of three apps, `loginTotpStep2` over the code to scan, `loginTotpUnableToScan`, `loginTotpStep3`, `loginTotpStep3DeviceName`, the fields `authenticatorCode` and `loginTotpDeviceName`, `logoutOtherSessions`, `doSubmit` |
| Set up | Typing the key | `loginTotpUnableToScan` | As above, with `loginTotpManualStep2`, the key, `loginTotpScanBarcode` and `loginTotpManualStep3` in place of the code to scan |
| Set up | Refused | No code, a wrong code, or no name for a second phone | `missingTotpMessage`, `invalidTotpMessage` or `missingTotpDeviceNameMessage` next to the field. `configureTotpMessage` goes |
| Code | Default | Every later sign-in, after the password | `loginAccountTitle`'s words, the username, `loginOtpOneTime`, `doLogIn` |
| Code | Refused | No code, a wrong code, or a right code while the account is locked after wrong ones | `invalidTotpMessage` next to the field, or while locked the two `account…DisabledMessageTotp` keys: the same words for all, so the page doesn't say which it was |

## The invited person

What someone sees from the email to the app. Plan 3.3 is proving which of Keycloak's emails and pages carry this, so the keys here are names for the meaning; 3.4 maps them to Keycloak's and writes the mapping here.

| State | When | What the person sees |
|---|---|---|
| Invite email | An invite is sent, or sent again | `invited.email.subject`, `invited.email.body` |
| Choose a password | The link in the email | The New password page, with `invited.password` in place of `resetPasswordMessage`, which speaks of an old password they don't have |
| Joined | They chose a password in the browser they carry on in | No page: they land on the app's Home |
| Joined, elsewhere | Keycloak can't carry on into the app | `invited.done.title`, `invited.done.body`, `backToApplication` |
| Link no longer works | It ran out, was used, was cancelled or was replaced by a newer one | `errorTitle`, `invited.expired`, `backToApplication` |
| Reset email from an admin | An admin sent a password reset | `admin-reset.email.subject`, `admin-reset.email.body` |

If Keycloak uses one message for every link that no longer works, `link.expired.any` takes the place of `invited.expired` and of the three approved `expiredAction…` messages in `design/sign-in-pages.md`, which tell an invited person to reset a password they never had. That changes approved words, so it is Harry's to approve.

## Words for People and Invite

Built by 3.8, with "Who can open it".

| Key | Text |
|---|---|
| `org.menu` | Organisation settings |
| `org.heading` | Organisation settings |
| `org.refused.title` | Only admins can open this |
| `org.refused.body` | You aren't an admin of your organisation. If you need something changed here, ask someone who is. |
| `two-step.title` | Two-step sign-in needed |
| `two-step.body` | Admins sign in with a password and a code from an app on their phone. Sign in again to carry on. If you haven't set it up yet, you'll be shown how. |
| `two-step.submit` | Sign in again |
| `two-step.stalled.title` | Two-step sign-in didn't complete |
| `two-step.stalled.body` | You signed in, but without the code from your phone. Sign in once more, and report it if it happens again. |
| `people.heading` | People |
| `people.loading` | Loading people |
| `people.search` | Find a person |
| `people.results.one` | 1 person found |
| `people.results.many` | {count} people found |
| `people.you` | {person} (you) |
| `people.admin` | Admin |
| `people.none` | Nobody else is here yet. Invite someone to get started. |
| `people.nobody.title` | Nobody found for "{query}" |
| `people.nobody.body` | Check the spelling. If they aren't here yet, invite them. |
| `people.failed.title` | The list of people can't be loaded |
| `people.failed.body` | There may be people here, even though none show. |
| `status.active` | Active |
| `status.invited` | Invited |
| `status.expired` | Invite expired |
| `status.deactivated` | Deactivated |
| `ask.retry` | Try again |
| `invite.open` | Invite someone |
| `invite.heading` | Invite someone |
| `invite.body` | We'll email them a link to choose a password and sign in. |
| `invite.first` | First name |
| `invite.last` | Last name |
| `invite.email` | Email |
| `invite.first.required` | Enter their first name. |
| `invite.last.required` | Enter their last name. |
| `invite.name.invalid` | This name can't be used. Make it shorter, or leave out symbols. |
| `invite.email.required` | Enter their email address. |
| `invite.email.invalid` | Enter a full email address, such as sam@example.com. |
| `invite.submit` | Send invite |
| `invite.busy` | Sending |
| `invite.close` | Close |
| `invite.done` | Invite sent to {email}. |
| `invite.done.body` | If it doesn't arrive in a few minutes, ask them to check their spam folder. |
| `invite.unsent.title` | The invite email didn't go |
| `invite.unsent.body` | {person} is in the list as Invited, but has no link yet. |
| `invite.exists.title` | {email} is already in your organisation |
| `invite.exists.body` | They have an active account, so they don't need an invite. |
| `invite.already.title` | {email} is already invited |
| `invite.already.body` | Open their page to send the invite again. |
| `invite.deactivated.title` | {email} belongs to someone who was deactivated |
| `invite.deactivated.body` | Open their page to reactivate them. They keep the account they had. |
| `invite.taken.title` | {email} can't be invited |
| `invite.taken.body` | Check the address, or use a different one. |
| `invite.unsure` | We can't tell whether the invite went. Try again: they won't be added twice. |
| `invite.view` | Open their page |

`action.to-list` is in `design/screens.md`. `{query}` is what was typed, trimmed.

## Words for the person page

Built by 3.9.

| Key | Text |
|---|---|
| `person.loading` | Loading this person |
| `person.email` | Email |
| `person.status` | Status |
| `person.back` | Back to people |
| `person.gone.title` | This person isn't here |
| `person.gone.body` | Their invite may have been cancelled, or the link may be wrong. |
| `ask.keep` | Go back |
| `ask.busy` | Saving |
| `change.failed.title` | That didn't finish |
| `change.failed.body` | Part of it may have happened. Try again to finish it: doing it twice does no harm. |
| `email.failed.title` | The email didn't go |
| `email.failed.body` | Nothing was sent to {email}. Try again in a few minutes. |
| `email.failed.resend` | Their old link may have stopped working. |
| `last-admin.title` | Your organisation needs an admin |
| `last-admin.note` | This is the only admin. Make someone else an admin before you remove or deactivate this one. |
| `joined.title` | {person} has already joined |
| `joined.body` | They have used their invite, so it can't be sent again or cancelled. |
| `resend.submit` | Send the invite again |
| `resend.done` | New invite sent to {email}. The old link no longer works. |
| `cancel.open` | Cancel the invite |
| `cancel.ask` | Cancel {person}'s invite? |
| `cancel.body` | Their link stops working and they are taken off the list of people. You can invite them again later. |
| `cancel.submit` | Cancel the invite |
| `cancel.done` | {person}'s invite is cancelled. |
| `reset.open` | Send a password reset |
| `reset.ask` | Email {person} a link to choose a new password? |
| `reset.body` | It goes to {email}. Their old password works until they choose a new one. |
| `reset.body.admin` | They still need two-step sign-in as well. |
| `reset.submit` | Send the link |
| `reset.done` | Password reset sent to {email}. |
| `reset.no-email` | They have no email address, so a password reset can't be sent. |
| `admin.make.open` | Make admin |
| `admin.make.ask` | Make {person} an admin? |
| `admin.make.body` | They will be able to invite and deactivate people, choose admins, and transfer what people own. They still can't open examples that aren't shared with them. They'll need two-step sign-in, and will be shown how to set it up. |
| `admin.make.submit` | Make admin |
| `admin.make.done` | {person} is now an admin. |
| `admin.make.later` | It can take a few minutes to show here. |
| `admin.remove.open` | Remove as admin |
| `admin.remove.ask` | Remove {person} as an admin? |
| `admin.remove.body` | They keep their account and everything they own, but can no longer open Organisation settings. |
| `admin.remove.ask.self` | Stop being an admin? |
| `admin.remove.body.self` | You keep your account and everything you own, but can no longer open Organisation settings. Only another admin can change this back. |
| `admin.remove.submit` | Remove as admin |
| `admin.remove.done` | {person} is no longer an admin. |
| `deactivate.open` | Deactivate |
| `deactivate.ask` | Deactivate {person}? |
| `deactivate.body` | They won't be able to sign in. If they are signed in now, they can carry on for about a minute. You can reactivate them later. |
| `deactivate.body.owned` | What they own stays theirs, and people it is shared with can still open it. You can transfer it before or after. |
| `deactivate.ask.self` | Deactivate your own account? |
| `deactivate.body.self` | You'll be signed out and won't be able to sign in again. Only another admin can reactivate you. |
| `deactivate.submit` | Deactivate |
| `deactivate.done` | {person} is deactivated. If they were signed in, they can carry on for about a minute. |
| `reactivate.open` | Reactivate |
| `reactivate.ask` | Reactivate {person}? |
| `reactivate.body` | They can sign in again with the password they had, and open what is still theirs or shared with them. |
| `reactivate.body.admin` | They will be an admin again. |
| `reactivate.submit` | Reactivate |
| `reactivate.done` | {person} can sign in again. |

## Words for What they own and Transfer

Built by 3.12. `{person}` owns the items now and `{new}` is the person chosen to own them, named by the same rule.

| Key | Text |
|---|---|
| `own.heading` | What they own |
| `own.loading` | Loading this list |
| `own.heading.self` | What you own |
| `own.note` | You can transfer these to a colleague. You can't open the ones that aren't shared with you. |
| `own.note.self` | You can transfer these to a colleague. |
| `own.type.example` | Example |
| `own.none` | They don't own anything. |
| `own.none.self` | You don't own anything. |
| `own.failed.title` | This list can't be loaded |
| `own.failed.body` | There may be items here, even though none show. |
| `own.all` | Select all |
| `own.choose` | Select at least one to transfer. |
| `transfer.open` | Transfer |
| `transfer.heading.one` | Transfer 1 item from {person} |
| `transfer.heading.many` | Transfer {count} items from {person} |
| `transfer.search` | Find the new owner |
| `transfer.results.owner` | Owns them now |
| `transfer.results.you` | You can't transfer to yourself |
| `transfer.names-failed.body` | You can't choose a new owner until they load. Nothing has been transferred. |
| `transfer.body` | {new} will be able to rename, share and delete what you transfer. {person} no longer will. Other people it is shared with keep their access. |
| `transfer.body.self` | {new} will be able to rename, share and delete what you transfer. You no longer will. Other people it is shared with keep their access. |
| `transfer.submit` | Transfer |
| `transfer.busy` | Transferring |
| `transfer.close` | Close |
| `transfer.done.one` | {new} now owns 1 more item. |
| `transfer.done.many` | {new} now owns {done} more items. |
| `transfer.tell` | Setpiece doesn't tell them, so let them know. |
| `transfer.partial.title` | {done} of {count} transferred to {new} |
| `transfer.failed.title` | Nothing was transferred to {new} |
| `transfer.left` | {person} still owns: |
| `transfer.gone` | Already deleted or moved by someone else: |
| `transfer.retry` | Transfer what is left |
| `transfer.unsure.title` | We can't tell what was transferred |
| `transfer.unsure.body` | These may or may not have moved to {new}. Try again to finish: |
| `transfer.refused.title` | You can't transfer to {new} |
| `transfer.refused.body` | They don't have an active account in your organisation. Choose someone else. |
| `transfer.self.title` | You can't transfer to yourself |
| `transfer.self.body` | An admin can't take over what someone else owns. Choose a colleague. |

`{done}` is how many have moved to `{new}` since the dialog opened, over every try, and `{count}` how many that is out of. Choosing a different new owner starts both again, with the items left. The words ending in `.one` are for 1.

## Words for My profile

Built by 3.10, which also changes `me.heading` and `menu.profile` in `design/screens.md` from "Profile" to "My profile", because an admin now sees other people's pages too.

| Key | Text |
|---|---|
| `password.heading` | Password |
| `password.body` | You'll choose a new one on the sign-in page, then come back here. You may be asked for your old password first. |
| `password.submit` | Change password |
| `password.busy` | Opening |
| `password.done` | Your password is changed. |
| `password.failed.title` | Your password wasn't changed |
| `password.failed.body` | Your old password still works. Try again. |

## Words for two-step sign-in

Built by 3.6 in set-piece-project's Keycloak theme. The keys are Keycloak's own, and `design/sign-in-pages.md`, "How to use the tables", says how to copy them. Keycloak's words stay for the app names, `loginTotpType`, `loginTotpAlgorithm`, `loginTotpDigits`, `loginTotpInterval` and `doCancel` ("Cancel"). `reauthenticate` is 3.10's, and shows to everyone.

| Key | Text |
|---|---|
| `loginTotpTitle` | Set up two-step sign-in |
| `configureTotpMessage` | Admins sign in with a password and a code from an app on their phone. |
| `loginTotpStep1` | On your phone, install one of these apps if you don't have one: |
| `loginTotpStep2` | In the app, add an account and scan this code: |
| `loginTotpUnableToScan` | Can't scan it? |
| `loginTotpManualStep2` | In the app, add an account and type this key: |
| `loginTotpScanBarcode` | Scan a code instead |
| `loginTotpManualStep3` | If the app asks for settings, use these: |
| `loginTotpStep3` | Type the 6-digit code the app shows, then choose Continue. |
| `loginTotpStep3DeviceName` | Give this phone a name, so you can tell it from any other you add. |
| `authenticatorCode` | Code from the app |
| `loginTotpDeviceName` | Phone name |
| `loginOtpOneTime` | Code from the app on your phone |
| `missingTotpMessage` | Enter the code from the app. |
| `missingTotpDeviceNameMessage` | Enter a name for this phone. |
| `invalidTotpMessage` | That code isn't right. Use the one the app shows now. If it still doesn't work, wait a few minutes and try again. |
| `accountTemporarilyDisabledMessageTotp` | That code isn't right. Use the one the app shows now. If it still doesn't work, wait a few minutes and try again. |
| `accountPermanentlyDisabledMessageTotp` | That code isn't right. Use the one the app shows now. If it still doesn't work, wait a few minutes and try again. |
| `reauthenticate` | Enter your password again to carry on. |

## Words for the invited person and the admin's reset email

`{organisation}` is the organisation's name, `{link}` the link and `{time}` how long it lasts, such as "12 hours". An empty line starts a new paragraph, written `\n\n`. The HTML version has the same words, with the link on the words "Choose a password" or "Choose a new password", as `passwordResetBodyHtml` does.

| Key | Text |
|---|---|
| `invited.email.subject` | You're invited to Setpiece |
| `invited.email.body` | You've been invited to join {organisation} on Setpiece. Open this link to choose a password and sign in:\n\n{link}\n\nThe link works once, and for {time}. If it runs out, ask the person who invited you for a new one.\n\nIf you weren't expecting this, ignore this email. |
| `invited.password` | Choose a password to finish setting up your account. |
| `invited.done.title` | Your account is ready |
| `invited.done.body` | Go to Setpiece and sign in with your email and new password. |
| `invited.expired` | This invite no longer works. If you have already chosen a password, open Setpiece and sign in. If not, ask the person who invited you for a new invite. |
| `link.expired.any` | This link has expired or has already been used. If it was an invite, ask the person who invited you for a new one. If it was for a new password, choose "Forgotten your password?" when you sign in. |
| `admin-reset.email.subject` | Choose a new Setpiece password |
| `admin-reset.email.body` | An admin at {organisation} has sent you a link to choose a new password for Setpiece:\n\n{link}\n\nThe link works once, and for {time}. Your old password works until you choose a new one.\n\nIf you weren't expecting this, ask an admin before you use it. |

## What the words rely on

| Build | What must be true |
|---|---|
| 3.4 | An answer that tells I5, I6, I7, I8 and I9 apart, each with its own code, and gives the person's id for I6 to I8, so `invite.view` works. Its own code on send again and cancel for an invite already used (D11), and on send again for an email the mail server didn't take (D10). A cancelled invite leaves the list, and its email can be invited again. The invited person can sign in with their email. "Forgotten your password?" must not let someone in on a cancelled or expired invite |
| 3.5 | Its own code for the only admin (D8). Deactivating signs the person out for good within about a minute: if the measured time is different, change `deactivate.body` and `deactivate.done`. Whether a deactivated admin stays an admin is 3.5's to settle: the words follow what the service says, on the page and in `reactivate.body.admin`. A deactivated admin never counts as the one admin left |
| 3.6 | Its own code for a session with no second step (O3), never a plain `forbidden`. Setting it up counts as having used it, so nobody meets O4 straight after. `two-step.submit` must make Keycloak ask for the second step: a plain sign-in returns at once while Keycloak's own session lives, which ends in O4 |
| 3.8 | A way for the app to know the person is an admin, for `org.menu` |
| 3.4, 3.8, 3.11 | The lists of people and of what someone owns are complete, or say that more follow, so the app reads every page before P2, P3, D4, W2 or W3 shows. A list cut short with no word of it would leave a leaver's items behind |
| 3.9 | The reset is a link by email, never a password the admin sees or types. Its own code when the mail server didn't take it (D10) |
| 3.10 | The helper passes Keycloak's `kc_action` on, and gives `kc_action_status` back to `/me` |
| 3.11 | An answer for each item, so T7 to T10 can name them, also for an example with no link to its organisation: never a plain `forbidden` for that, which would show O2 to an admin. An item already moved to the same new owner answers as moved, so a repeat after a timeout isn't T9. A code each for T11 and T12. The old owner loses rename, share and delete; everyone else's access stays |

## What words can't fix

- **A lost phone.** No screen in the plan clears an admin's two-step sign-in, and a password reset doesn't (3.6). Today only the operator can, in Keycloak. An organisation with one admin should have a second.
- **An admin can still reach an item in two steps,** by transferring it to a colleague who shares it back (`docs/designs/org-admin.md` in set-piece-project). The record of the transfer shows it.
- **An email that never arrives looks sent.** The app knows only that the mail server took it.

## Other files the builds change

- `design/site-map.md`: the routes and the menu item (3.8, 3.9), My profile (3.10), and "Search, admin and organisation setup" under "Not in the alpha" (3.8).
- `design/screens.md`: Profile (3.10), and a line each for the new screens that points here (3.8, 3.9, 3.12).
- `design/message-catalogue.md`: any new code gets its row or a line under "Codes left out" (3.8, 3.9, 3.12).
- `design/sign-in-pages.md`: the three `expiredAction…` messages, if `link.expired.any` is used and Harry approves it (3.4).
