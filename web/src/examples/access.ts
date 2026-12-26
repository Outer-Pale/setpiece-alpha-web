import type { Example } from "@/api";
import { words } from "@/messages/words";

export type Access = Example["access"];

// The person's access to an example (B5, T1-02): only the owner has
// `can_change` and `can_share` (model.fga), so either flag means Owner.
export const isOwner = (access: Access): boolean => access.change || access.share;

export const accessWord = (access: Access): string => (isOwner(access) ? words["access.owner"] : words["access.viewer"]);

// The person id pattern sample checks (example.ts:173, the contract's `user`),
// applied after trimming spaces and lowercasing (design/flow-share.md, S3).
const PERSON_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The id as it will be sent, or undefined when it is not a person id. */
export function toPersonId(typed: string): string | undefined {
  const id = typed.trim().toLowerCase();
  return PERSON_ID.test(id) ? id : undefined;
}
