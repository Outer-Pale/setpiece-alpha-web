// The real start-up and drain (server.ts run) with one extra route that takes 1.5 s, for the drain test.
import { setTimeout as sleep } from "node:timers/promises";
import { run } from "../../src/server.ts";

await run({
  env: process.env,
  ...(process.env.TEST_SECRETS_ROOT === undefined ? {} : { secretsRoot: process.env.TEST_SECRETS_ROOT }),
  routes: (app) => {
    app.get("/slow", async (request) => {
      request.log.info({ event: "test.slow.started" }, "slow request started");
      await sleep(1500);
      return { done: true };
    });
  },
});
