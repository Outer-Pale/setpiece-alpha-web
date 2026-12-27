import type { Example } from "@/api";
import { words } from "@/messages/words";

export type Access = Example["access"];

// The person's access to an example (B5, T1-02): only the owner has
// `can_change` and `can_share` (model.fga), so either flag means Owner.
export const isOwner = (access: Access): boolean => access.change || access.share;

export const accessWord = (access: Access): string => (isOwner(access) ? words["access.owner"] : words["access.viewer"]);
