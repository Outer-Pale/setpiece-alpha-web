import AxeBuilder from "@axe-core/playwright";
import { test, type Page } from "@playwright/test";

// AN-08 and AN-09 report as warnings, never failures (OP-438): each finding is a test annotation, shown in the
// report, and a GitHub `::warning` line when run in Actions.
function warn(type: string, description: string): void {
  test.info().annotations.push({ type, description });
  if (process.env.GITHUB_ACTIONS) console.log(`::warning title=${type}::${description.replaceAll("\n", " ")}`);
}

/** AN-09: runs axe on the page as it is now and warns once per rule that fails. */
export async function checkA11y(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  for (const v of violations) warn("AN-09 axe", `${v.id} (${v.impact ?? "?"}) on ${v.nodes.length} node(s): ${v.help}`);
}

/** AN-08: first load under 3 s on the dev stack. Reads the navigation timing of the page's last load. */
export async function checkFirstLoad(page: Page, budgetMs = 3000): Promise<void> {
  const ms = await page.evaluate(() => {
    const [nav] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    return nav ? nav.loadEventEnd - nav.startTime : -1;
  });
  if (ms < 0) warn("AN-08 timing", `no navigation timing for ${page.url()}`);
  else if (ms > budgetMs) warn("AN-08 timing", `${page.url()} loaded in ${Math.round(ms)} ms, over ${budgetMs} ms`);
}
