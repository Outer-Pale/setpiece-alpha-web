import { randomUUID } from "node:crypto";
import { OPENFGA, startHealthy, stop } from "../fixtures/docker.ts";
import { expect, test } from "../fixtures/test.ts";

// Journey 5 (OP-443): a dependency fails. OpenFGA stops while Alice renames an example; the save shows the
// catalogue's temporarily-unavailable state with Try again, her typed name stays in the field, and once OpenFGA
// is back Try again saves it (A7). Words are design/screens.md's and design/message-catalogue.md's. This file
// runs after every other test (the `-last` projects in playwright.config.ts), and OpenFGA is started again on
// every path.

test("[A7] OpenFGA down: Temporarily unavailable, the typed name kept, and Try again saves once it is back", async ({
  api,
  personPage,
}) => {
  const alice = await api("alice");
  const example = await alice.createExample();
  const page = await personPage("alice");
  await page.goto(`/examples/${example.id}`);
  await expect(page.getByRole("heading", { level: 1, name: example.name })).toBeVisible();

  await page.getByRole("button", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename this example" });
  const typed = `e2e ${randomUUID().slice(0, 8)}`;
  await rename.getByLabel("Name").fill(typed);

  try {
    stop(OPENFGA);
    await rename.getByRole("button", { name: "Save" }).click();
    // Sample's check answers authz-unavailable, or Kong answers 503 once sample reports not ready: one title.
    // The API layer may retry a 503 first, so wait for the state rather than for a time.
    const state = rename.getByRole("alert");
    await expect(state.getByRole("heading", { name: "Temporarily unavailable" })).toBeVisible({ timeout: 60_000 });
    await expect(rename.getByLabel("Name")).toHaveValue(typed);
  } finally {
    await startHealthy(OPENFGA);
  }

  // The first tries after OpenFGA starts may still fail for a few seconds (the issue's notes), so press
  // Try again until the dialog closes on a saved rename.
  // Try again is only shown between attempts, and one press can stay pending through the API layer's own
  // retries (about 7 s), so the button is checked without waiting and the dialog given longer than that chain.
  await expect(async () => {
    if (await rename.isHidden()) return;
    const retry = rename.getByRole("button", { name: "Try again" });
    if (await retry.isVisible()) await retry.click({ timeout: 1000 });
    await expect(rename).toBeHidden({ timeout: 15_000 });
  }).toPass({ timeout: 90_000 });
  await expect(page.getByRole("heading", { level: 1, name: typed })).toBeVisible();
});
