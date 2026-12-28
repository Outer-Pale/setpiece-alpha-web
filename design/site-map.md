# Site map

The alpha's routes, navigation order, product slots and person menu (OP-420, AF-05, design plan step 1). Behaviour only, no looks. Sources: the spec's screen inventory (https://claude.ai/artifact/CZMCrnPkkzx89gpjKYcTGw, "Design plan"), the 18 Dec project review's interface contract ("App routes", "Helper origin", "Selectors"), and the R5 note (`research/R5-reference-patterns.md`). Where this file and merged code differ, the code wins and this file is corrected.

Route parameters are written in the spec's form, `/examples/:id`. TanStack Router spells it `/examples/$id`.

## Routes

| Route | Screen | In the shell | Who can reach it | Built by |
|---|---|---|---|---|
| `/` | Home | yes | any signed-in person | T3-02 (OP-427) |
| `/examples` | Examples list | yes | any signed-in person | T3-05 |
| `/examples/:id` | Example detail | yes | anyone who may read the example; everyone else gets "Example not available" | T3-05, T3-06, T3-07, T3-08 |
| `/me` | My profile | yes | any signed-in person | T3-04, plan 3.10 (Change password, which opens Keycloak's page and comes back here) |
| `/organisation` | none | | | Plan 3.8: goes to `/organisation/people` |
| `/organisation/people` | Organisation settings, People | yes | any admin; anyone else gets "Only admins can open this" (`design/people-admin.md`) | Plan 3.8 |
| `/organisation/people/:id` | Organisation settings, one person | yes | any admin; anyone else gets "Only admins can open this" (`design/people-admin.md`) | Plan 3.9 |
| `/signed-out` | Signed out | no | anyone, signed in or not; the post-logout landing page | T2-04, T3-04 |
| any other path | Page not found | yes | any signed-in person | T3-02 |

Create, Rename, Delete and Share are dialogs on the list or detail page, and Invite is one on People. They have no route of their own.

Signed-out visitors who open a shell route go to Keycloak and come back to the route they asked for (AF-01). `/signed-out` is the only app route that needs no session.

Reserved prefixes, served by the session helper and never used as app routes: `/api` (forward to Kong), `/auth` (sign-in, callback, me, logout) and `/assets` (built files). Every other GET serves `index.html`. The helper is on `http://localhost:4000`.

## Navigation order

The sidebar lists, in this order:

| Item | State | Goes to |
|---|---|---|
| Examples | live | `/examples` |
| Floors | Coming later | nothing |
| Projects | Coming later | nothing |
| Library | Coming later | nothing |

- The three slots are disabled items: the label, the text "Coming later", `aria-disabled="true"`, no link and no route. They are shown so a person sees where the product will grow, not faked with data (spec D2, AF-05).
- The slots stay in the Tab order, so a screen reader still finds them and hears that they are disabled. The skip link, the first Tab stop on every shell page, takes a keyboard user past the sidebar to the page (OP-458).
- "Coming later" is the wording. AF-05 says "not yet available" as a description; the inventory and T3-02's shell test use "Coming later" (T4 review, decision 5).
- Why this order: Examples is the only live work, so it comes first (R5 N1, N2). Floors comes next because it is the product's main way to organise work, from personal up to organisation (FE-42, R5 N4). Projects sit on floors (FE-45), and the Library is the first application that files into a floor (FE-48), so they follow. This is the spec's order, so T3-02 needs no change.
- No item is greyed out by permission: the sidebar has no item a signed-in person cannot use (R5 N5).
- The current item is marked as current. Example detail marks Examples as current.

## Shell header and person menu

Every shell page shows:

- **Organisation name**: the name from `/auth/me` ("Development" for `dev`). When it is `null`, the header shows nothing in its place. Test id `org-name`.
- **Person menu**, opened from the person's name (test id `person-name`; when the name is `null`, the email; when both are `null`, "Your account"). The menu holds, in order:
  1. My profile, to `/me`
  2. Organisation settings, to `/organisation/people`, for admins only (plan 3.8)
  3. Sign out (menu item "Sign out"), which ends the app and Keycloak sessions and lands on `/signed-out` (AF-03)
- **Build stamp**: `v{version} · {commit}` (AF-07, test id `build-stamp`).

## Sign-in and return

- Any shell route, with its search string and hash, is a valid return target. After a lapsed session (A8) or a signed-out visit (AF-01) the person comes back to the same page, with typed input kept where the form saved a draft.
- `/signed-out` offers "Sign in again", which signs in and goes to `/`.
- A sign-in that fails at the callback is a small page served by the helper, not the app (review X-6). See screens.md, Signed out.

## Not in the alpha

From FE-40 and the spec's non-goals. No slot, route or placeholder is added for these:

- Notification bar (FE-40, FE-41): no push channel exists (front end requirements G8).
- Revealable menu beyond the sidebar, and the file browser (FE-40).
- Search, and organisation setup beyond People (FE-49 onwards).
- A "Shared with you" view (R5 N3): not a page of its own. The examples list has a "Shared with me" filter (plan 2.12; `design/screens.md`, Examples list), and the Owner or Viewer label per row covers A4.
- Operator views: they stay in Grafana.
