contracts/: vendored copies of set-piece-project contracts, at the commit in SOURCE (OP-428).

- `sample/openapi.yaml`: sample's contract, the only service the browser reaches.
- `SOURCE`: the pinned set-piece-project commit, for the contract and the stack.

To move the pin: `pnpm contracts:sync <sha> && pnpm --filter web gen`, then fix `tsc` and commit all of it in one PR. CI's "Contract is current" step fails if the copy or the generated types are stale.
