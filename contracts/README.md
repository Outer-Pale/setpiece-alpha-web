contracts/: vendored copies of set-piece-project contracts, at the commit in SOURCE (OP-428).

- `sample/openapi.yaml`: sample's contract, for the examples.
- `people/openapi.yaml`: people's contract, for who is in the person's organisation (plan 2.10) its invites (plan 3.8), and its members and what an admin can do to them (plan 3.9). The browser reaches all of it but `/v1/people/{id}/active`, which is for services.
- `SOURCE`: the pinned set-piece-project commit, for the contract and the stack.

To move the pin: `pnpm contracts:sync <sha> && pnpm --filter web gen`, then fix `tsc` and commit all of it in one PR. CI's "Contract is current" step fails if a copy or the generated types are stale.
