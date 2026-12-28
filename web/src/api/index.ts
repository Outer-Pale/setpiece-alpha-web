// The API layer's public surface (AN-11): screens import from "@/api" only.
export { ApiError, type ApiErrorKind, type Problem } from "./problem";
export type { Etag, WithEtag } from "./etag";
export { createQueryClient } from "./retry";
export { signOutKey, useMe, useSignOut, type Me } from "./session";
export {
  useAccountCheck,
  useCancelInvite,
  useChangeMember,
  useColleagues,
  useCreateExample,
  useDeleteExample,
  useExample,
  useExamples,
  useHolders,
  useInvites,
  useIsAdmin,
  useMember,
  useMembers,
  useNotAdmin,
  useRenameExample,
  useResendInvite,
  useSendInvite,
  useShareExample,
  useUnshareExample,
  type ChangedExample,
  type CreateExampleInput,
  type DeleteExampleInput,
  type Example,
  type ExampleSummary,
  type Holder,
  type Invite,
  type Member,
  type MemberChange,
  type MemberChangeInput,
  type Person,
  type RenameExampleInput,
  type SendInviteInput,
  type ShareExampleInput,
  type UnshareExampleInput,
  type Whole,
} from "./hooks";
export { useOwned, useTransfer, type OwnedItem, type TransferItem, type TransferRound, refusesNewOwner } from "./transfer";
