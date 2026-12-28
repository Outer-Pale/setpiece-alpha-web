# Sign-in pages and the reset email

The words on the pages Keycloak serves (sign in, forgotten password, new password, expired links and errors) and in its reset email (People and access plan, 1.7). **Harry approved them on 26 Dec 2026.** Change them here first; plan 1.10's Keycloak theme in set-piece-project copies them. The words for "Your account isn't set up" and the app's own errors are in `design/message-catalogue.md`. The words for two-step sign-in, invites and an admin's reset email are in `design/people-admin.md`, and Harry has not approved those yet.

The pages and states below were read off Keycloak 26.8.2, the platform's version, running the platform's realm with password reset turned on and a test mail server. A theme built from the tables below was then run through every state except Timed out, which was not reproduced.

## How to use the tables

- `key` is Keycloak's own message key. The theme sets it in `login/messages/messages_en.properties`, or `email/messages/messages_en.properties` for the email. Pages keep Keycloak's own templates, except for the contact line, which the theme adds with a key of its own, `contactHelp`, and `{0}` in place of `{contact}`.
- `{0}` and `{3}` are Keycloak's placeholders. Keycloak reads these values as Java message formats, so write each apostrophe twice in the properties file (`isn''t`).
- "Setpiece alpha" is the app's name, as in the app's page titles. It is written out because the realm has no display name, and Keycloak would show `setpiece`.

## Contact

One setting, `SUPPORT_CONTACT`: a line of plain text the operator types, such as `Sam Lee (sam@example.com)`. It is shown as typed, never as HTML.

- **Set:** the line `contact.help` ("Need help? Contact {contact}.", `design/screens.md`) shows at the foot of every page below, and in the app where `design/message-catalogue.md` says.
- **Not set:** the line is left out. No other words depend on it.
- The sign-in page is open to anyone who can reach it, so the contact is public. The operator's instructions must say so.
- The reset email leaves it out: anyone can have that email sent, and its last line already says what to do.

## Pages and states

| Page | State | When | What the person sees |
|---|---|---|---|
| Sign in, username | Default | Any sign-in | `loginAccountTitle`, `usernameOrEmail`, `doLogIn` |
| Sign in, username | Empty | Sent with no username | `invalidUsernameMessage` next to the field |
| Sign in, username | Email sent | After Forgotten password, whether or not the account exists, and even when the mail server is down | `emailSentMessage` above the field. Keycloak has no separate "email sent" page |
| Sign in, username | Account with no email | Forgotten password for an account that has no email address. No email goes out | `emailSentMessage`, as for every other account |
| Sign in, username | Link expired | A reset link that is too old, opened in the browser that asked for it | `expiredActionTokenSessionExistsMessage` above the field |
| Sign in, username | Timed out | The person waited too long and Keycloak starts again | `loginTimeout` above the field |
| Sign in, password | Default | After a username, whether or not it exists | The username with a button to change it (`restartLoginTooltip`), `password`, `doForgotPassword`, `doLogIn` |
| Sign in, password | Refused | Wrong or empty password, unknown username, or an account locked after repeated wrong passwords | `invalidUserMessage` next to the field, the same words for all four, so the page doesn't say which it was |
| Forgotten password | Default | `doForgotPassword` | `emailForgotTitle`, `emailInstruction`, `usernameOrEmail`, `doSubmit`, `backToLogin` |
| Forgotten password | Empty | Sent with no username | `missingUsernameMessage` next to the field |
| Code | From the email | The link in the email, for someone with two-step sign-in, before the new password (plan 3.6). Its words are in `design/people-admin.md`, "Words for two-step sign-in" | `loginAccountTitle`, `loginOtpOneTime`, `doLogIn` |
| New password | From the email | The link in the email | `updatePasswordTitle`, `resetPasswordMessage`, two password fields, `logoutOtherSessions`, `doSubmit` |
| New password | First sign-in | Signed in with a temporary password | As above, with `updatePasswordMessage` |
| New password | Refused | Empty, too short, the same as the username, or the two don't match | `missingPasswordMessage`, `invalidPasswordMinLengthMessage`, `invalidPasswordNotUsernameMessage` or `notMatchPasswordMessage` |
| Password changed | Same browser | The link was opened in the browser that asked for it | No page: the person is signed in and lands in the app |
| Password changed | Another browser | The link was opened somewhere else | `accountUpdatedTitle`, `accountUpdatedMessage`, and `backToApplication` |
| Page expired | Default | A sign-in page that is no longer current, usually after Back | `pageExpiredTitle`, then two lines, each ending in the link `doClickHere` |
| Can't continue | Link expired or used | A reset link already used, or too old and opened in another browser | `errorTitle`, then `expiredActionMessage` or `expiredActionTokenNoSessionMessage`, and `backToApplication` |
| Can't continue | Account turned off | The operator disabled the account | `errorTitle`, `accountDisabledMessage`, and `backToApplication` |
| Can't continue | Cookies missing | The sign-in cookie expired or is blocked | `errorTitle`, `cookieNotFoundMessage`, and `backToApplication` |
| Can't continue | Broken link | The link was cut short or is not Keycloak's | `errorTitle`, `invalidCodeMessage` |

Faults in the platform's own set-up, such as a wrong return address (`invalidParameterMessage`), keep Keycloak's words under `errorTitle`: only the operator can act on them.

## What words can't fix

Found while checking the pages, for the plans that build them:

- **A turned-off account shows at sign-in.** Its username alone, before any password, goes to the "Can't continue" page, while an unknown username does not. Left as it is for now (plan 1.5, 26 Dec 2026, the project coordinator's call; Harry can change it): it shows only accounts that are turned off, and the words tell a real person what to do. Closing it means asking for the username and password on one page.
- **A reset doesn't show whether an account exists** (plan 1.5). A real, unknown or turned-off account, and one with no email address, all get `emailSentMessage`. The error page this list once gave for an account with no email address did not come back when plan 1.5 tried it. Keycloak sends the email before it answers, which took up to 10 seconds against 0.02 for an unknown name, so the platform now holds every answer until 4 seconds after the form was sent. A mail server slower than that still makes the answer late.
- **Too many resets get a bare error, not a page** (plan 1.5). After 10 in a minute or 30 in an hour from one address, which one office may share, Kong answers 429; with too many in progress at once it answers 503. Keycloak isn't asked, so no words here can show.
- **The reset link lasts 30 minutes** (plan 1.5; Keycloak's default is 5). The words follow by themselves.
- **With no email set up, the sign-in page has no forgotten-password link** (plan 1.5), because no email could arrive.
- **A mail server that is down looks like success** to the person, so only an alert can show it.

## Words for the pages

| key | words |
|---|---|
| loginTitle | Sign in · Setpiece alpha |
| loginTitleHtml | Setpiece alpha |
| loginAccountTitle | Sign in |
| usernameOrEmail | Username or email |
| username | Username |
| password | Password |
| showPassword | Show password |
| hidePassword | Hide password |
| restartLoginTooltip | Use a different username |
| doLogIn | Sign in |
| doForgotPassword | Forgotten your password? |
| invalidUsernameMessage | Enter your username or email. |
| invalidUserMessage | That username or password isn't right. |
| accountTemporarilyDisabledMessage | That username or password isn't right. |
| accountPermanentlyDisabledMessage | That username or password isn't right. |
| loginTimeout | You took too long to sign in, so we've started again. |
| expiredCodeMessage | You took too long to sign in, so we've started again. |
| emailForgotTitle | Forgotten your password? |
| emailInstruction | Enter your username or email, and we'll email you a link to choose a new password. |
| missingUsernameMessage | Enter your username or email. |
| doSubmit | Continue |
| backToLogin | Back to sign in |
| emailSentMessage | If that account exists, we've emailed it a link to choose a new password. If it doesn't arrive in a few minutes, check your spam folder, then try again. |
| updatePasswordTitle | Choose a new password |
| resetPasswordMessage | Your old password works until you finish here. |
| updatePasswordMessage | Your password is temporary. Choose your own to carry on. |
| passwordNew | New password |
| passwordConfirm | New password again |
| logoutOtherSessions | Sign out everywhere else |
| missingPasswordMessage | Enter a new password. |
| notMatchPasswordMessage | The two passwords don't match. |
| invalidPasswordMinLengthMessage | Use {0} characters or more. |
| invalidPasswordNotUsernameMessage | Your password can't be your username. |
| accountUpdatedTitle | Your password is changed |
| accountUpdatedMessage | Go back to Setpiece and sign in with your new password. |
| backToApplication | Go to Setpiece |
| pageExpiredTitle | This page has expired |
| pageExpiredMsg1 | To start signing in again, |
| pageExpiredMsg2 | To carry on where you were, |
| doClickHere | use this link |
| errorTitle | Sign-in can't continue |
| expiredActionMessage | This link has expired or has already been used. To get a new one, choose "Forgotten your password?" when you sign in. |
| expiredActionTokenNoSessionMessage | This link has expired or has already been used. To get a new one, choose "Forgotten your password?" when you sign in. |
| expiredActionTokenSessionExistsMessage | This link has expired or has already been used. To get a new one, choose "Forgotten your password?" when you sign in. |
| accountDisabledMessage | This account is turned off. If you need it, ask the person who gave it to you. |
| cookieNotFoundMessage | Your sign-in expired, or your browser is blocking cookies. Allow cookies for this site, then open Setpiece again. |
| invalidCodeMessage | This link doesn't work. Check that you opened all of it, or open Setpiece and sign in again. |

## Words for the reset email

`{0}` is the link and `{3}` how long it lasts, such as "30 minutes". `\n` is a line break in the plain-text version.

| key | words |
|---|---|
| passwordResetSubject | Choose a new Setpiece password |
| passwordResetBody | Someone asked to reset the password for your Setpiece account. If it was you, open this link to choose a new one:\n\n{0}\n\nThe link works once, and for {3}.\n\nIf it wasn't you, ignore this email. Your password stays the same. |
| passwordResetBodyHtml | <p>Someone asked to reset the password for your Setpiece account. If it was you, use this link to choose a new one:</p><p><a href="{0}">Choose a new password</a></p><p>The link works once, and for {3}.</p><p>If it wasn't you, ignore this email. Your password stays the same.</p> |
