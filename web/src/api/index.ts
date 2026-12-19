// The API layer's public surface (AN-11): screens import from "@/api" only.
export { ApiError, type ApiErrorKind, type Problem } from "./problem";
export type { Etag, WithEtag } from "./etag";
export { createQueryClient } from "./retry";
export {
  useCreateExample,
  useDeleteExample,
  useExample,
  useExamples,
  useRenameExample,
  useShareExample,
  useUnshareExample,
  type CreateExampleInput,
  type DeleteExampleInput,
  type Example,
  type ExampleSummary,
  type RenameExampleInput,
  type ShareExampleInput,
  type UnshareExampleInput,
} from "./hooks";
