// The API layer's public surface (AN-11): screens import from "@/api" only.
export { ApiError, type ApiErrorKind, type Problem } from "./problem";
export type { Etag, WithEtag } from "./etag";
export { createQueryClient } from "./retry";
export { signOutKey, useMe, useSignOut, type Me } from "./session";
export {
  useAccountCheck,
  useColleagues,
  useCreateExample,
  useDeleteExample,
  useExample,
  useExamples,
  useHolders,
  useRenameExample,
  useShareExample,
  useUnshareExample,
  type ChangedExample,
  type CreateExampleInput,
  type DeleteExampleInput,
  type Example,
  type ExampleSummary,
  type Holder,
  type Person,
  type RenameExampleInput,
  type ShareExampleInput,
  type UnshareExampleInput,
  type Whole,
} from "./hooks";
