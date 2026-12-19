#!/bin/sh
# A10 (OP-428): a contract change must break the web type-check. Renames the
# `name` property in a copy of sample's contract (R2's rule: a bare `name:` key
# and a `- name` entry in `required`, never `name: id` of a path parameter),
# regenerates the types over the committed file, and passes only when tsc fails
# on `name`. The committed types are put back however the script ends.
set -eu
cd "$(dirname "$0")/.."
generated=src/api/generated/sample.ts
tmp="$(mktemp -d)"
cp "$generated" "$tmp/sample.ts.orig"
trap 'cp "$tmp/sample.ts.orig" "$generated"; rm -rf "$tmp"' EXIT

sed -E 's/^( +)name:$/\1title:/; s/^( +)- name$/\1- title/' ../contracts/sample/openapi.yaml > "$tmp/openapi.yaml"
if cmp -s ../contracts/sample/openapi.yaml "$tmp/openapi.yaml"; then
  echo "A10: the rename changed nothing; the contract has no bare name: property" >&2
  exit 1
fi
pnpm exec openapi-typescript "$tmp/openapi.yaml" -o "$generated"

if pnpm exec tsc -p tsconfig.json > "$tmp/tsc.log" 2>&1; then
  echo "A10 FAILED: tsc passed after renaming name to title in the contract" >&2
  exit 1
fi
cat "$tmp/tsc.log"
if ! grep -q "TS2339: Property 'name' does not exist" "$tmp/tsc.log"; then
  echo "A10 FAILED: tsc failed, but not on reading the renamed response field" >&2
  exit 1
fi
echo "A10 OK: tsc failed after renaming name to title"
