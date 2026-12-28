# People admin

The words and states of Organisation settings (People, Invite, the person page, What they own, Transfer), My profile's Change password, and two-step sign-in (People and access plan, 3.7; built by 3.4, 3.6, 3.8, 3.9, 3.10 and 3.12). Behaviour and words only, no looks. **Proposed: Harry has not approved these words yet.** Change them here first; the build that uses a Words table adds it to `web/test/messages.test.ts`, so the app follows it.

Written before the services behind these screens, some of which are built now. "What the words rely on" lists what each must do for the words to be true: if a build finds one false, change the words here.

## What it does

- An **admin** (the plan's Org admin) can invite people, deactivate and reactivate them, make and remove admins, send a password reset, and transfer what someone owns.
- An admin can't open an example that isn't shared with them. They see only its name and type, when transferring. They can't transfer anything to themselves (Harry, 28 Dec 2026).
- People are deactivated, never deleted. Only an invite that nobody has used can be taken back.
- There is always at least one admin, and every admin uses two-step sign-in.

## Where it is

- The person menu has `org.menu` between `menu.profile` and Sign out, for admins only. While the app doesn't know whether the person is an admin, the item is left out.
- People is at `/organisation/people` and a person at `/organisation/people/:id`. `/organisation` goes to People, the only section so far.
- Invite and Transfer are dialogs, with no route of their own.
- An invited person has no page: they have no person id until they join, and an invite's id changes each time it is sent again (plan 3.3). Their row in People holds what can be done.

## Rules for every state

- **`{person}`** is as in `design/share-by-name.md`: the name, else the email, else the id, with the email in brackets when two people have one name. `{email}` is their email address.
- **An admin's own row or page** uses the words ending in `.self` where there are any.
- **Codes.** A failure not named below shows its row in `design/message-catalogue.md`, in the dialog or above the page's content, with the details line and the contact line by the catalogue's rules. `unauthenticated` and `no-organization` keep the behaviour they have everywhere else. The catalogue's `forbidden` row never shows here, because it says to ask the example's owner: O2 and O3 take its place.
- **A list that failed to load says so.** It never looks empty.
- **Asking first.** Every change to a person or an invite, but sending the invite again, asks first, in place. Nothing is sent before the person confirms. `ask.keep` closes the question.
- **One change at a time.** While a change is in flight, no other change button on the page can fire. Starting a change clears the message of the one before.
- **Reload after every change,** whether it worked, failed or timed out. What the page shows comes from the reload, never from the button that was pressed.
- **Trying again is always safe.** Every people action can be repeated (the plan, "Two systems, one action"), so P9, P10, D9, D10 and I11 always offer `ask.retry`, which sends the same change with the same key, even when the reloaded page now shows the other button.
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

The code is 403 `two-step-needed` (3.6). `two-step.submit` signs in through the helper with `two_step=1`, which makes Keycloak ask for the password again and then for the code, or show Set up two-step sign-in. It comes back to the same page with `#two-step` on its address, which is how O4 is told from O3: an admin who goes back from Keycloak's page without finishing sees again what they left, so O3 the first time.

## People

The heading is `org.heading`, with `people.heading` under it and the button `invite.open`. Active and invited people come first, then deactivated people, each in order of name. An invited person goes by the name the admin typed until they join and type their own.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| P1 | Loading | The list has not answered | `people.loading` | Wait |
| P2 | List | The whole list answered. One too long to read whole is P6 | One row per person: `{person}`, their email under a name, their status, and `people.admin` for an admin. The admin's own row says `people.you`. An Invited or Invite expired row has the buttons `resend.submit` and `cancel.open`, named `resend.label` and `cancel.label` for a screen reader. Those two hold the button's own words, so that someone who speaks to their computer can say what they see | Open an active or deactivated person; search; `invite.open` |
| P3 | Only you | The list holds nobody but the admin | Their row, then `people.none` | `invite.open` |
| P4 | Searching | Something is typed in `people.search`. Matching is as in `design/share-by-name.md`, "Finding people", in the browser | The matching rows. `people.results.one` or `people.results.many` for a screen reader | Open a person |
| P5 | Nobody found | Nobody matches | `people.nobody.title`, `people.nobody.body` | Change the search |
| P6 | List failed | Any failure to load any part of the list, but O2 and O3 | `people.failed.title`, `people.failed.body`. No rows, and never `people.none` | `ask.retry`; `invite.open` still works |
| P7 | Asking to cancel | `cancel.open` was pressed. Nothing is sent yet | In that row: `cancel.ask`, `cancel.body` | `cancel.submit`; `ask.keep` |
| P8 | Sent again, or cancelled | It worked | Above the list: `resend.done` or `cancel.done`. While it is in flight, `ask.busy` on the button, which can't fire again | Carry on |
| P9 | Email not sent | An invite was sent again, and the mail server didn't take it or no email is set up. The invite they had is as it was | Above the list: `email.failed.title`, `email.failed.body`, `email.failed.resend`, and the contact line when a contact is set | `ask.retry` |
| P10 | Not finished | Any other failure or a timeout, on send again or cancel | Above the list: `change.failed.title`, `change.failed.body`, and the contact line when a contact is set | `ask.retry` |
| P11 | Changed | 404 on send again or cancel: the invite was used, cancelled or sent again since the list loaded, which includes this admin's own earlier try that timed out but went through (P10) | Above the list: `invite.gone.title`, `invite.gone.body` | Carry on |

| Status | When | What it says |
|---|---|---|
| Active | They can sign in | `status.active` |
| Invited | They were invited and haven't joined, and the newest link sent to them still works | `status.invited` |
| Invite expired | The newest link sent to them ran out before they used it | `status.expired` |
| Deactivated | An admin deactivated them | `status.deactivated` |

## Invite

A dialog with `invite.first`, `invite.last` and `invite.email`, sent by `invite.submit`. All three are needed: People shows the name until the person joins, when they type their own. The dialog stays open after an invite, for the next one.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| I1 | Start | The dialog opens | `invite.heading`, `invite.body`, the three fields | Type; `invite.close` |
| I2 | Not valid | A field is empty, or the email isn't one, before sending. Or the service answers 400 `validation-failed` for that field | Next to the field: `invite.first.required`, `invite.last.required`, `invite.email.required` or `invite.email.invalid`. A name that was typed but refused: `invite.name.invalid` | Fix it |
| I3 | Sending | The invite is in flight | `invite.busy` on the button, which can't fire again, and the fields can't be changed | Wait |
| I4 | Sent | The invite is stored and the mail server took the email | `invite.done`, `invite.done.body`. The fields empty and the list reloads, showing them as Invited | Invite someone else; `invite.close` |
| I5 | Not sent | The mail server didn't take the email, or no email is set up. Nothing is stored | `invite.unsent.title`, `invite.unsent.body`, and the contact line when a contact is set. What was typed stays | `ask.retry`, which sends it again. It goes once the fields say something else, here and in I10 and I11 |
| I6 | Already here | The email belongs to an active person in the organisation | `invite.exists.title`, `invite.exists.body`. What was typed stays | `invite.view`; change the email |
| I7 | Already invited | The email has an invite that still works. An expired one is replaced by the new one, as I4 | `invite.already.title`, `invite.already.body` | `invite.close`; change the email |
| I8 | Deactivated | The email belongs to a deactivated person | `invite.deactivated.title`, `invite.deactivated.body` | `invite.view`; change the email |
| I9 | Can't be used | The email belongs to an account outside the organisation. The words don't say so | `invite.taken.title`, `invite.taken.body`, and the contact line when a contact is set | Change the email |
| I10 | Failed | Any other failure | The catalogue row. What was typed stays | `ask.retry`, when the answer allows a retry |
| I11 | Timed out | `deadline-exceeded`, or any other 504: the invite may have gone | `invite.unsure`. The list reloads | `ask.retry`, which can't invite them twice |

`invite.view` opens that person's page and forgets what was typed. An invite in flight goes on when the dialog is closed. If it then fails, the dialog opens again with what was typed; if it works, the page says I4's words.

## Person page

The heading is `{person}`. Under it: `person.email`, `person.status` with the status words above, and `people.admin` for an admin. What the page offers follows the status. `person.back` is above the heading in every state but O2.

When the page can't load again after a change, the change's message stays and D2 takes the place of the rest. If that message has `ask.retry`, D2 is left out: its button loads the page again too. What they own stays while a transfer is open, in flight or has a message. When only the list of people can't be loaded, the page can't tell whether D4 applies, so it offers every button and D8 answers.

| Status | What it offers |
|---|---|
| Active | `reset.open` (not on the admin's own page: My profile has Change password), `admin.make.open` or `admin.remove.open`, `deactivate.open`, and What they own |
| Deactivated | `reactivate.open`, and What they own |

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| D1 | Loading | The person has not answered | `person.loading` | Wait |
| D2 | Failed | The person can't be loaded | The catalogue row | `ask.retry`; `person.back` |
| D3 | Not here | 404, on opening the page or on a change, or a 400 on opening it: the address is wrong | `person.gone.title`, `person.gone.body` in place of the page | `person.back` |
| D4 | The only admin | The list shows no other active admin | `last-admin.note` in place of `admin.remove.open` and `deactivate.open` | Make someone else an admin |
| D5 | Asking | A button ending in `.open` was pressed | The question in the table below | Its button; `ask.keep` |
| D6 | In flight | The change was sent | `ask.busy` on the button, which can't fire again | Wait |
| D7 | Done | The change worked | The done words in the table below | Carry on |
| D8 | Refused, the only admin | The service refused because no admin would be left. Usually D4 comes first; this is two admins acting at once | `last-admin.title`, `last-admin.note` | Make someone else an admin |
| D9 | Not finished | The change failed or timed out, `deadline-exceeded` included. Keycloak, the admin role and the record are changed one after another, so part of it may have happened | `change.failed.title`, `change.failed.body`, and the contact line when a contact is set | `ask.retry` |
| D10 | Email not sent | The mail server didn't take a reset, or no email is set up | `email.failed.title`, `email.failed.body`, and the contact line when a contact is set | `ask.retry` |
| D11 | Changed meanwhile | 409 `member-deactivated` on a reset or on Make admin, or 409 `no-email` on a reset: the page was out of date, and nothing was done. Not D9 | The question closes, the page says `person.stale`, seen and announced, and loads again, with the buttons for how the person is now, or `reset.no-email` | Carry on |

| Change | The question | Its button | When it is done |
|---|---|---|---|
| Send a password reset | `reset.ask`, `reset.body`; for an admin also `reset.body.admin` | `reset.submit` | `reset.done` |
| Send a password reset, no email address | None: `reset.no-email` in place of `reset.open` | | |
| Make admin | `admin.make.ask`, `admin.make.body` | `admin.make.submit` | `admin.make.done`; when the reloaded page doesn't show it yet, also `admin.make.later` |
| Remove admin | `admin.remove.ask`, `admin.remove.body` | `admin.remove.submit` | `admin.remove.done` |
| Remove admin, yourself | `admin.remove.ask.self`, `admin.remove.body.self` | `admin.remove.submit` | O2 takes the page, with no other message |
| Deactivate | `deactivate.ask`, `deactivate.body`, `deactivate.body.owned`; for an admin also `deactivate.body.admin` | `deactivate.submit` | `deactivate.done` |
| Deactivate, yourself | `deactivate.ask.self`, `deactivate.body.self` | `deactivate.submit` | Signs out, to Signed out |
| Reactivate | `reactivate.ask`, `reactivate.body` | `reactivate.submit` | `reactivate.done` |

A deactivated person who tries to sign in sees `accountDisabledMessage` (`design/sign-in-pages.md`).

## What they own

A section of the person page, for an active or deactivated person. Its heading is `own.heading`. On the admin's own page, `own.heading.self`, `own.note.self`, `own.none.self`, `transfer.body.self` and `transfer.left.note.self` take the place of the words without `.self`. It lists names and types and links to nothing.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| W1 | Loading | The list has not answered | `own.loading` | Use the rest of the page |
| W2 | List | The whole list answered | `own.note`, then one row per item, in order of name: a tick box, its name and its type (`own.type.example`). Nothing is ticked | Tick some, or `own.all`; then `transfer.open` |
| W3 | Nothing | They own nothing | `own.none`. No buttons | |
| W4 | Failed | Any failure to load any part of the list | `own.failed.title`, `own.failed.body`. Never `own.none`. The rest of the page works | `ask.retry` |
| W5 | None ticked | `transfer.open` with nothing ticked. Nothing opens | `own.choose` next to the button | Tick some |

## Transfer

A dialog that moves the ticked items to one new owner. Finding the new owner works as the Share dialog's search does (`design/share-by-name.md`, N1 to N9), over the active people in the page's list of people, with that file's `share.search.hint`, `share.search.loading`, `share.results.one`, `share.results.many`, `share.results.more`, `share.none.*` and `share.choose`.

| Id | State | When | What the person sees | What they can do |
|---|---|---|---|---|
| T1 | Start | The dialog opens | `transfer.heading.one` or `transfer.heading.many` (when another new owner is being chosen, only what is left counts), the field `transfer.search` | Type; `transfer.close` |
| T2 | Can't be chosen | A result owns the items now, or is the admin | The row says `transfer.results.owner` or `transfer.results.you`, and can't be chosen | Choose someone else |
| T3 | Names can't be loaded | As N7 | `share.names-failed.title`, `transfer.names-failed.body` | `ask.retry`; `transfer.close` |
| T4 | Chosen | A person was chosen | `{new}` in the field, then `transfer.body`. This is the question: there is no second one | `transfer.submit`; `transfer.close` |
| T5 | Transferring | The transfer is in flight | `transfer.busy` on the button, which can't fire again. Closing the dialog doesn't stop it: What they own then says `transfer.busy`, and the message of T6 to T12 with its button | Wait |
| T6 | All moved | Items moved and none is left, after one try or several | `transfer.done.one` or `transfer.done.many`, then `transfer.tell`. What they own reloads | `transfer.close` |
| T7 | Some moved | At least one item has moved to `{new}` in this dialog, in any try, and at least one is left | `transfer.partial.title`, `transfer.left`, the name of each item whose answer says it didn't move, but T9's, and `transfer.left.note`. The new owner stays chosen | `transfer.retry`, which sends only the items left; `transfer.close` |
| T8 | None moved | Nothing has moved to `{new}` in this dialog, in any try, and at least one item is left | `transfer.failed.title`, `transfer.left`, their names and `transfer.left.note`, and the contact line when a contact is set | As T7 |
| T9 | Some already gone | An item's answer says it was deleted or is no longer theirs | `transfer.gone` and its name, after the words of T6, T7 or T8. It isn't counted as moved. When nothing has moved and none is left, `transfer.failed.title` and `transfer.gone` only | `transfer.close` |
| T10 | Not known | At least one item has no answer that settles it: the transfer timed out, the connection was lost, or a server error doesn't say (every 5xx but `authz-unavailable`, and `idempotency-in-progress`). This comes before T6 to T9, which show only once every item has an answer; the reloaded list alone can't say whether an item moved or was deleted | `transfer.unsure.title`, `transfer.unsure.body` and the name of each item with no answer | `ask.retry`, which sends those items again to the same new owner. One that had already moved answers as moved. An answer that says only how this try went (412, or `authz-unavailable`) leaves it here; after a 412 the next try goes with its present version. Then T6, T7, T8 or T9 |
| T11 | New owner refused | The service says the new owner has no active account, so what is left doesn't move | `transfer.refused.title`, `transfer.refused.body`. When something had moved before that, T7's title and names come first. The choice is cleared | Choose someone else |
| T12 | To yourself, refused | The service says the new owner is the admin. T2 normally stops it first | `transfer.self.title`, `transfer.self.body`. The choice is cleared | Choose someone else |

An item that changed while the dialog was open isn't a conflict to settle: the admin never saw its contents, so `transfer.retry` sends it with its present version.

Each item is its own request, one after another. After two items in a row with no answer the rest isn't sent, and counts as left. Leaving the page doesn't stop a transfer, but its message is lost: the list, when the page is opened again, shows what is still theirs. A transfer that stops halfway leaves the item with nobody who can rename, share or delete it, still listed under `{person}` (`docs/designs/org-admin.md` in set-piece-project). The app can't tell which items those are, so `transfer.left` doesn't say `{person}` owns them, and `transfer.left.note` says why to finish.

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

What someone sees from the email to the app. Plan 3.3 proved the way: Keycloak's own organisation invites (`docs/designs/invites.md` in set-piece-project). The invite's states were met in Keycloak 26.8.2, but for a name that is too long. The admin's reset email was tried there too (3.5).

| State | When | What the person sees |
|---|---|---|
| Invite email | An invite is sent, or sent again | `orgInviteSubject`, `orgInviteBody` |
| Join form | The link in the email | `organization.member.register.title`, then email (already filled in), password twice, first name and last name, `doRegister`, `backToLogin`. The account is made only now. The theme's copy of the form sends the email as the username and hides that field, and labels the second password `invited.passwordConfirm`: Keycloak's label there is "New password again", which is for the New password page |
| Join form | Refused | Next to the field: `error-user-attribute-required` for an empty name, `error-person-name-invalid-character` or `error-invalid-length-too-long` for a name that can't be used, `missingPasswordMessage`, `invalidPasswordMinLengthMessage` or `invalidPasswordNotUsernameMessage` as on the New password page, or `invalidPasswordConfirmMessage` |
| Join form | Signed in as someone else in this browser. Found only after the form is sent | `errorTitle`, `differentUserAuthenticated`, `backToApplication` |
| Joined | The form was accepted | No page: they are signed in and land on the app's Home |
| Link no longer works | It was used, was cancelled or was replaced by a newer one | `expiredActionMessage` as the heading, then `staleInviteOrgLink` |
| Link no longer works | It ran out | `errorTitle`, then `expiredActionTokenNoSessionMessage` or `expiredActionMessage` |
| Reset email from an admin | An admin sent a password reset | `executeActionsSubject`, `executeActionsBody` |
| Reset link opened | The link in that email, unused and within its 30 minutes | `confirmExecutionOfActions` as the heading, `requiredAction.UPDATE_PASSWORD`, and `proceedWithAction`, which opens the New password page. Keycloak shows this page first |

A dead reset link and a dead invite link share `expiredActionMessage` and `expiredActionTokenNoSessionMessage`. The approved words for both, in `design/sign-in-pages.md`, tell the reader to choose "Forgotten your password?", which an invited person can't use because they have no account yet. `link.expired.any` replaces both. That changes approved words, so it is Harry's to approve; until then those two keep the approved words.

## Words for People and Invite

Built by 3.8, with "Who can open it". The `ask.*`, `change.*` and `email.failed.*` words are used on the person page too.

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
| `invite.body` | We'll email them a link to set up their account. |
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
| `invite.unsent.body` | Nobody was invited. What you typed is kept, so you can try again in a few minutes. |
| `invite.exists.title` | {email} is already in your organisation |
| `invite.exists.body` | They have an active account, so they don't need an invite. |
| `invite.already.title` | {email} is already invited |
| `invite.already.body` | Find them in the list to send the invite again. |
| `invite.deactivated.title` | {email} belongs to someone who was deactivated |
| `invite.deactivated.body` | Open their page to reactivate them. They keep the account they had. |
| `invite.taken.title` | {email} can't be invited |
| `invite.taken.body` | Check the address, or use a different one. |
| `invite.unsure` | We can't tell whether the invite went. Try again: they won't be added twice. |
| `invite.view` | Open their page |
| `ask.keep` | Go back |
| `ask.busy` | Saving |
| `change.failed.title` | That didn't finish |
| `change.failed.body` | Part of it may have happened. Try again to finish it: doing it twice does no harm. |
| `email.failed.title` | The email didn't go |
| `email.failed.body` | Nothing was sent to {email}. Try again in a few minutes. |
| `email.failed.resend` | The last invite they were sent hasn't changed. |
| `resend.submit` | Send the invite again |
| `resend.label` | Send the invite again to {person} |
| `resend.done` | New invite sent to {email}. The old link no longer works. |
| `cancel.open` | Cancel the invite |
| `cancel.label` | Cancel the invite for {person} |
| `cancel.ask` | Cancel {person}'s invite? |
| `cancel.body` | Their link stops working and they are taken off the list of people. You can invite them again later. |
| `cancel.submit` | Cancel the invite |
| `cancel.done` | {person}'s invite is cancelled. |
| `invite.gone.title` | {person}'s invite has changed |
| `invite.gone.body` | They may have joined, or the invite may have been cancelled or sent again. The list shows how things are now. |

`action.to-list` is in `design/screens.md`. `{query}` is what was typed, trimmed.

## Words for the person page

Built by 3.9.

| Key | Text |
|---|---|
| `person.loading` | Loading this person |
| `person.email` | Email |
| `person.status` | Status |
| `person.back` | Back to people |
| `person.stale` | Nothing was done, because this page was out of date. |
| `person.gone.title` | This person isn't here |
| `person.gone.body` | The link may be wrong. Look for them in the list of people. |
| `last-admin.title` | Your organisation needs an admin |
| `last-admin.note` | This is the only admin. Make someone else an admin before you remove or deactivate this one. |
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
| `deactivate.body.admin` | They will stop being an admin, and won't be one if you reactivate them. |
| `deactivate.ask.self` | Deactivate your own account? |
| `deactivate.body.self` | You'll be signed out and won't be able to sign in again. Only another admin can reactivate you. |
| `deactivate.submit` | Deactivate |
| `deactivate.done` | {person} is deactivated. If they were signed in, they can carry on for about a minute. |
| `reactivate.open` | Reactivate |
| `reactivate.ask` | Reactivate {person}? |
| `reactivate.body` | They can sign in again with the password they had, and open what is still theirs or shared with them. |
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
| `transfer.names-failed.body` | You can't choose a new owner until they load. |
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
| `transfer.left` | Not transferred yet: |
| `transfer.left.note` | {person} may not be able to rename, share or delete these until you finish. |
| `transfer.left.note.self` | You may not be able to rename, share or delete these until you finish. |
| `transfer.gone` | Already deleted or moved by someone else: |
| `transfer.retry` | Transfer what is left |
| `transfer.unsure.title` | We can't tell what was transferred |
| `transfer.unsure.body` | These may or may not have moved to {new}. Try again to finish: |
| `transfer.refused.title` | You can't transfer to {new} |
| `transfer.refused.body` | They don't have an active account in your organisation. Choose someone else. |
| `transfer.self.title` | You can't transfer to yourself |
| `transfer.self.body` | An admin can't take over what someone else owns. Choose a colleague. |

`{done}` is how many have moved to `{new}` since the dialog opened, over every try, and `{count}` how many that is out of. Choosing a different new owner starts both again, with the items left; choosing an earlier one again counts what had already moved to them. The words ending in `.one` are for 1.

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

In set-piece-project's Keycloak theme (3.6). Once someone has set up an app, the code is asked for at every sign-in, and after opening the link in a reset email, before the new password. A lost phone needs the operator. The keys are Keycloak's own, and `design/sign-in-pages.md`, "How to use the tables", says how to copy them. Keycloak's words stay for the app names, `loginTotpType`, `loginTotpAlgorithm`, `loginTotpDigits`, `loginTotpInterval` and `doCancel` ("Cancel"). `reauthenticate` is 3.10's, and shows to everyone.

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

The invite's keys are Keycloak's own, but for `invited.passwordConfirm` and `link.expired.any`. In `orgInviteBody`, `{0}` is the link, `{3}` the organisation and `{4}` how long the link lasts, such as "7 days". `orgInviteBodyPersonalized`, which Keycloak uses when it has both names, takes the same words. In the reset email, `{0}` and `{4}` are the same two. Keycloak doesn't give that email the organisation's name. `\n` is a line break. The HTML versions have the same words, with the link on "Set up your account" or "Choose a new password", as `passwordResetBodyHtml` does. Keycloak's words stay for `email`, `firstName`, `lastName` and `requiredFields`.

| Key | Text |
|---|---|
| `orgInviteSubject` | You're invited to Setpiece |
| `orgInviteBody` | You've been invited to join {3} on Setpiece. Open this link to set up your account:\n\n{0}\n\nThe link works once, and for {4}. If it runs out, ask the person who invited you for a new one.\n\nIf you weren't expecting this, ignore this email. |
| `organization.member.register.title` | Set up your Setpiece account |
| `doRegister` | Create account |
| `invited.passwordConfirm` | Password again |
| `invalidPasswordConfirmMessage` | The two passwords don't match. |
| `error-user-attribute-required` | Fill this in. |
| `error-person-name-invalid-character` | Leave out symbols that aren't part of a name. |
| `error-invalid-length-too-long` | Use {2} characters or fewer. |
| `differentUserAuthenticated` | You are signed in as {0}. Open Setpiece and sign out, then open your link again. |
| `staleInviteOrgLink` | If you have already joined, open Setpiece and sign in. |
| `link.expired.any` | This link has expired or has already been used. If it was an invite, ask the person who invited you for a new one. If it was for a new password, choose "Forgotten your password?" when you sign in. |
| `executeActionsSubject` | Choose a new Setpiece password |
| `executeActionsBody` | An admin at your organisation has sent you a link to choose a new password for Setpiece:\n\n{0}\n\nThe link works once, and for {4}. Your old password works until you choose a new one.\n\nIf you weren't expecting this, ask an admin before you use it. |
| `confirmExecutionOfActions` | Your next step |
| `requiredAction.UPDATE_PASSWORD` | Choose a new password |
| `proceedWithAction` | Continue |

## What the words rely on

| Build | What must be true |
|---|---|
| 3.4 | An answer that tells I5, I6, I7, I8 and I9 apart, each with its own code, and gives the person's id for I6 and I8, so `invite.view` works. On send again, a code of its own when the mail server didn't take it (P9), and 404 on send again or cancel once the invite is used, cancelled or replaced (P11). A cancelled invite leaves the list, and its email can be invited again. One invite at a time for each email address, so that trying again while the first try is still running (I11) can't send two links of which only one works. The invited person can sign in with their email |
| 3.5 | Built (`docs/designs/org-admin.md`, "Admins and accounts", in set-piece-project). The only admin is 409 `last-admin` (D8), and an email that wasn't taken is 503 `email-not-sent` (D10). Someone another admin has just deactivated is 409 `member-deactivated` on a reset or on Make admin, and no address is 409 `no-email` (both D11). Deactivating signs the person out for good, and what they have open worked for 64 seconds when measured (65 is the most), so "about a minute" stands. A deactivated admin stops being an admin, and isn't one when reactivated |
| 3.6 | Built (`docs/designs/org-admin.md`, "Two-step sign-in", in set-piece-project). Its own code for a session with no second step (O3), never a plain `forbidden`. Setting it up counts as having used it, so nobody meets O4 straight after. `two-step.submit` must make Keycloak ask for the second step: a plain sign-in returns at once while Keycloak's own session lives, which ends in O4 |
| 3.8 | A way for the app to know the person is an admin, for `org.menu`: `GET /v1/people/me` (3.2). A platform without it answers 404, and the item is left out |
| 3.4, 3.8, 3.11 | The lists of people, of invites and of what someone owns are complete, or say that more follow, so the app reads every page before P2, P3, D4, W2 or W3 shows. A list cut short with no word of it would leave a leaver's items behind |
| 3.9 | The reset is a link by email, never a password the admin sees or types (3.5) |
| 3.10 | The helper passes Keycloak's `kc_action` on, and gives `kc_action_status` back to `/me` |
| 3.11 | An answer for each item, so T7 to T10 can name them, also for an example with no link to its organisation: never a plain `forbidden` for that, which would show O2 to an admin. An item already moved to the same new owner answers as moved, so a repeat after a timeout isn't T9. A code each for T11 and T12. The old owner loses rename, share and delete; everyone else's access stays |

## What words can't fix

- **A lost phone.** No screen in the plan clears an admin's two-step sign-in, and a password reset doesn't (3.6). Today only the operator can, in Keycloak (`docs/coolify.md`, "A lost phone", in set-piece-project). An organisation with one admin should have a second.
- **An admin can still reach an item in two steps,** by transferring it to a colleague who shares it back (`docs/designs/org-admin.md` in set-piece-project). The record of the transfer shows it.
- **A refusal on the join form is fixed in Keycloak, in English:** "The invitation has expired or is no longer valid.", when the invite is cancelled or runs out while the form is open. Another, "Email does not match the invitation", can't be met by hand, because the email on the form can't be changed (3.4).
- **An email that never arrives looks sent.** The app knows only that the mail server took it.

## Other files the builds change

- `design/site-map.md`: the routes and the menu item (3.8, 3.9), My profile (3.10), and "Search, admin and organisation setup" under "Not in the alpha" (3.8).
- `design/screens.md`: Profile (3.10), and a line each for the new screens that points here (3.8, 3.9, 3.12).
- `design/message-catalogue.md`: any new code gets its row or a line under "Codes left out" (3.8, 3.9, 3.12).
- `design/sign-in-pages.md`: `expiredActionMessage` and `expiredActionTokenNoSessionMessage` become `link.expired.any`, once Harry approves it (3.4).
