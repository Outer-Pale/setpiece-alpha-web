# R3: the shell kit and the content policy

Spike for Linear OP-427 (T3-02), run 19 Dec 2026 in a cloud session, before the shell was built on it. Plan: OneDrive archive `alpha-frontend/plans/T3-02.md`; review `plans/T3-review.md` (R-10, gap 7).

## Result

**Go with Shadcn Admin, copying named files at a pinned commit; `style-src 'self' 'unsafe-inline'`, `script-src 'self'` unchanged.**

- The kit is current and MIT-licensed. Eight UI primitives, one hook and the stylesheet are copied as they come; three layout files are cut down. Nothing is cloned and deleted.
- Radix adds a `<style>` element when the person menu opens, so `style-src 'self'` fails in Chromium and Firefox. With `'unsafe-inline'` in `style-src` only, there is no violation in either. Vite's build has no inline script.
- Every dependency installs under the workspace's intake rules with caret ranges; no install script is allowed or needed.

The two values T2-06 (OP-432) needs: the policy string in `web/csp.ts` (the helper's header must equal it), and the fact that `web/dist/index.html` holds one external module script and nothing inline (`web/test/dist.test.ts`).

## The kit

| Question | Answer | How it was checked |
|---|---|---|
| Which kit, which version | Shadcn Admin 2.2.1, `satnaing/shadcn-admin@de00d9aecf83d50a2aba9770fdf25c4811b39281` | `git ls-remote https://github.com/satnaing/shadcn-admin main`; its `package.json` |
| Licence | MIT, "Copyright (c) 2024 Sat Naing". The text travels with the copied code: `web/src/components/ui/LICENSE-shadcn-admin` | its `LICENSE` |
| Current? | Yes: React ^19.2.5, TanStack Router ^1.168, TanStack Query ^5.99, Tailwind ^4.2, Vite ^8.1 | its `package.json` |
| Easy to cut down? | Yes. The shell needs 13 files; the rest (sign-in pages, axios, zustand, faker, recharts, cmdk, theme, font and direction switchers, team switcher, sponsors) is simply not copied | a build from only the copied files |

Copied as they come, each with a first-line provenance comment: `components/ui/` `sidebar`, `button`, `dropdown-menu`, `separator`, `sheet`, `tooltip`, `input`, `skeleton`; `hooks/use-mobile.tsx`; `styles/theme.css` and `styles/index.css`; `lib/utils.ts` (`cn` only); `components.json`. Cut down from the kit's `components/layout/`: `app-sidebar.tsx`, `nav-group.tsx`, `nav-user.tsx`, `authenticated-layout.tsx` (now `web/src/shell/`).

Edits to copied code, all small:

- `sidebar.tsx:3` `import { VariantProps, cva }` became `import { type VariantProps, cva }` (`verbatimModuleSyntax`).
- `sidebar.tsx` no longer writes the script-readable `sidebar_state` cookie (T3 review, gap 7), so the A9 cookie check needs no exception. The sidebar opens expanded on every load.
- `sidebar.tsx`'s skeleton calls `Math.random()` in `useMemo`, which `react-hooks/purity` refuses; one disable comment with the reason.
- `theme.css`: the Inter and Manrope font variables removed. `index.html` is the alpha's own, with no Google Fonts links (the kit's would break `style-src` and `font-src` and add an outside origin).
- `index.css`: the Collapsible animation removed (the nav has no collapsible groups).

Plain shadcn/ui blocks were the fallback. They were not needed: the kit's nav files already use TanStack Router's `Link`.

`ui.shadcn.com` (the shadcn CLI's registry) answers 403 through the cloud proxy, so the files came from `raw.githubusercontent.com` at the pinned SHA. `web/components.json` is committed, so `shadcn add` works from a machine that can reach the registry.

## The content policy

`vite preview` sends `web/csp.ts` as `Content-Security-Policy`. The check is `web/e2e-csp/shell.spec.ts`: it records every `securitypolicyviolation` event (through a binding, so all pages visited count) and every console line naming the policy, asserts none before the person menu opens, then opens it, follows Profile, and visits `/examples/abc`, `/signed-out` and `/nope`.

With `style-src 'self'` (log: `.work/op-427/strict-style-src.log`, not committed), both browsers fail at the final assertion, and the assertion before the menu opens passes, so the menu click is what triggers it:

```
✘  1 [chromium] › e2e-csp/shell.spec.ts:7:1 › the shell renders under script-src 'self' with no CSP violation
✘  2 [firefox] › e2e-csp/shell.spec.ts:7:1 › the shell renders under script-src 'self' with no CSP violation
    + Array [
    +   "http://localhost:4173/ style-src-elem inline",
    + ]
Chromium console: Applying inline style violates the following Content Security Policy directive 'style-src 'self''. …
Firefox console: Content-Security-Policy: The page's settings blocked an inline style (style-src-elem) from being applied … “style-src 'self'”.
```

The element comes from `react-remove-scroll-bar`, which Radix's modal menus and dialogs use (`react-style-singleton` creates a `<style>` and appends it to `<head>`). Dialogs (create, delete, share) and the mobile sheet lock scroll too, so `modal={false}` on menus would not be enough.

With `style-src 'self' 'unsafe-inline'`:

```
✓  2 [chromium] › e2e-csp/shell.spec.ts:7:1 › the shell renders under script-src 'self' with no CSP violation (811ms)
✓  1 [firefox] › e2e-csp/shell.spec.ts:7:1 › the shell renders under script-src 'self' with no CSP violation (1.9s)
2 passed (3.7s)
```

Why `'unsafe-inline'` and not a nonce: a nonce needs the helper to template `index.html` per response, which T2-06 rejected, plus `get-nonce` wiring. The risk it leaves (CSS injection) is small: React escapes text, the app renders no HTML strings, and `script-src` stays `'self'`. `react-style-singleton` reads `get-nonce`, so a nonce can be added later. This is Harry's call (T3 review question 1); the alpha goes ahead on the recommendation.

Styles set through React's `style` prop (the sidebar's width variables, Radix's popper position) go through the CSSOM, which `style-src` does not govern (MDN, `style-src`), and caused no violation.

Browsers: Chromium is the session's pre-installed build (`/opt/pw-browsers/chromium-1243`, through `PLAYWRIGHT_CHROMIUM_PATH`); Firefox 1586 downloaded with `playwright install firefox` in this session. CI installs both with `playwright install --with-deps`.

## Dependencies

Resolved versions from the lockfile, with publish date and licence from `https://registry.npmjs.org/<name>`. All are in the root catalog (`pnpm-workspace.yaml`), so later issues share one version.

| Package | Version | Published | Licence |
|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | 2026-10-14 | MIT |
| `@tanstack/react-router` | 1.171.0 | 2026-12-05 | MIT |
| `@tanstack/react-query` | 5.108.7 | 2026-12-08 | MIT |
| `@radix-ui/react-dialog` | 1.3.5 | 2026-12-16 | MIT |
| `@radix-ui/react-dropdown-menu` | 2.3.0 | 2026-12-16 | MIT |
| `@radix-ui/react-separator` | 1.2.3 | 2026-12-07 | MIT |
| `@radix-ui/react-slot` | 1.5.3 | 2026-12-07 | MIT |
| `@radix-ui/react-tooltip` | 1.5.0 | 2026-12-16 | MIT |
| `lucide-react` | 1.93.0 | 2026-12-16 | ISC |
| `class-variance-authority` | 0.7.1 | 2024-11-26 | Apache-2.0 |
| `clsx` | 2.1.1 | 2024-04-23 | MIT |
| `tailwind-merge` | 3.7.3 | 2026-12-01 | MIT |
| `tailwindcss`, `@tailwindcss/vite` | 4.3.5 | 2026-11-06 | MIT |
| `tw-animate-css` | 1.5.0 | 2026-12-15 | MIT |
| `vite` | 8.4.4 | 2026-12-15 | MIT |
| `@vitejs/plugin-react` | 6.3.1 | 2026-12-02 | MIT |
| `@types/react` | 19.3.4 | 2026-12-14 | MIT |
| `@types/react-dom` | 19.3.0 | 2026-09-09 | MIT |
| `eslint-plugin-react-hooks` | 7.1.1 | 2026-04-17 | MIT |
| `@playwright/test` | 1.66.0 | 2026-12-10 | Apache-2.0 |

The kit's individual `@radix-ui/react-*` packages are used, not the `radix-ui` umbrella, so the copied files keep their imports.

## Install under the intake rules

`pnpm install` passed with `minimumReleaseAge: 4320`, `trustPolicy: no-downgrade` and `strictDepBuilds: true`: "Lockfile passes supply-chain policies", and `allowBuilds` stays empty (Vite 8 has no esbuild postinstall). pnpm 12.29 listed one request: "Packages awaiting approval: @tanstack/react-router skills", a request to install agent skills shipped in the package. It is left unapproved; nothing in the build needs it, and `pnpm install --frozen-lockfile` exits 0 with it pending.

## Not checked

The Vite dev proxy (`/auth` and `/api` to `HELPER_URL`, default `http://localhost:4000`) needs a running helper with sign-in, which T2 builds. No issue checks it against a real helper (T3 review, gap 6); it is a developer convenience, not an acceptance item.
