# R5: reference patterns for navigation and edit conflicts

Spike R5 for OP-420: patterns, not visuals. Read 19 Dec 2026.

## Sources read

1. Palantir Foundry, "Projects and resources": https://www.palantir.com/docs/foundry/getting-started/projects-and-resources
2. Palantir Foundry, "Orientation and navigation": https://www.palantir.com/docs/foundry/getting-started/orientation-and-nav/ (the plan's URL ending `orientation-and-navigation` serves a "page not found" body; the docs' own link uses `-nav/`)
3. Notion, "Structure your sidebar with teamspaces": https://www.notion.com/help/guides/structure-sidebar-focused-work-teamspaces
4. Notion, "Navigate with the sidebar": https://www.notion.com/help/navigate-with-the-sidebar
5. Wikipedia, "Help:Edit conflict": https://en.wikipedia.org/wiki/Help:Edit_conflict

## Navigation patterns

- **N1. One "work" entry, scopes inside it.** Foundry's sidebar has a single Files item; personal and shared work are shortcuts on its landing page ("Portfolios, Projects, Your files, and Shared with you") (2). The sidebar is not split by who owns what.
- **N2. Personal space first, and the default.** Every Foundry user has a personal project where new resources land by default (1). Every Notion workspace has a Private section that only its owner sees (4).
- **N3. Shared-with-me is a view, not a place.** Notion files pages others invite you to under Shared, which appears "as soon as you invite someone" (4); Foundry has "Shared with you" (2). Neither moves the item.
- **N4. Team spaces sit between personal and organisation.** Notion lists Teamspaces with Shared and Private, and lets people reorder sections (3, 4). This matches Floors (FE-42: personal, team, department, organisation).
- **N5. Roles live on the container.** Foundry projects give users Viewer, Editor or Owner (1). Neither tool greys out navigation: what you can't reach is simply not listed (Notion private teamspaces) or marked with a padlock (closed teamspaces) (3).
- **N6. Person and account at the edge.** Foundry keeps Account (user id and groups) in the last sidebar section with Support (2).

## Conflict patterns

- **C1. Your text is never lost.** Wikipedia copies the person's change into a separate box labelled "Your text" (5).
- **C2. Show the current version beside it.** The other version sits on top, with the difference between them shown (5).
- **C3. The person chooses.** Work from the current version and reapply, or keep their own; then save again (5). Foundry and Notion edit live, so neither shows a save conflict.

## What the alpha takes

- N1, N2: Examples is the only live item; it is the alpha's one "work" entry (site-map.md, Navigation order).
- N4: Floors sits first of the slots, then Projects, then Library, matching the spec's order (site-map.md, Navigation order).
- N5: no slot is a link; "Coming later" is a disabled item, not a page (site-map.md). A viewer sees no change actions rather than greyed ones (screens.md, Example detail, Viewer).
- N3: a "Shared with you" filter is later, not alpha. The Owner or Viewer label per row covers A4.
- N6: Profile and Sign out sit in the person menu (site-map.md, Person menu).
- C1 to C3: the Conflict state keeps the person's input, shows the current name and version, and offers apply or discard (screens.md, Example detail; the words are T4-02's).
