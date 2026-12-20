import { useEffect } from "react";
import { useForm } from "react-hook-form";
import type { ApiError } from "@/api";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { catalogue } from "@/messages/catalogue";
import { fill, words } from "@/messages/words";
import { ProblemState } from "./problem-state";

// The contract's `Name` (minLength 1, maxLength 200); test/changes.test.tsx
// keeps these equal to contracts/sample/openapi.yaml.
export const NAME_MIN = 1;
export const NAME_MAX = 200;

/** What the form needs from useCreateExample or useRenameExample. */
export type NameAction<Input> = {
  isPending: boolean;
  error: ApiError<Input> | null;
  mutate: (input: Input) => void;
  retry: () => void;
};

// The Name field of the create and rename dialogs (design/screens.md: Create,
// Rename dialog). The name is checked before any call; the server's
// `validation-failed` with pointer `/name` shows next to the field; any other
// failure shows its catalogue row with the typed name kept, and Try again (or
// the same name sent again) reuses the action's key. A 412 or 404 is the
// conflict flow's to show (design/flow-conflict.md), so it shows no row here.
export function NameForm<Input>({
  defaultName,
  label = words["field.name"],
  submitLabel,
  cancel,
  action,
  toInput,
  onNameChange,
}: {
  defaultName: string;
  /** The field's label; the conflict panel calls it "Your change". */
  label?: string | undefined;
  submitLabel: string;
  /** In place of Cancel, which closes the dialog. */
  cancel?: { label: string; onClick: () => void } | undefined;
  action: NameAction<Input>;
  toInput: (name: string) => Input;
  /** Each change to the typed name, for the dialog's draft (OP-433). */
  onNameChange?: (name: string) => void;
}) {
  const form = useForm<{ name: string }>({ defaultValues: { name: defaultName } });
  const { error } = action;
  const onName = error?.code === "validation-failed" && error.errors.some((e) => e.pointer === "/name");
  const { setError } = form;
  useEffect(() => {
    if (onName) setError("name", { type: "server", message: catalogue["validation-failed"]!.body });
  }, [onName, error, setError]);
  const fieldError = form.formState.errors.name?.message;

  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={form.handleSubmit(({ name }) => action.mutate(toInput(name)))}>
      <div className="flex flex-col gap-2">
        <label htmlFor="example-name" className="text-sm font-medium">
          {label}
        </label>
        <Input
          id="example-name"
          autoComplete="off"
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "example-name-error" : undefined}
          {...form.register("name", {
            onChange: (event: { target: { value: string } }) => onNameChange?.(event.target.value),
            // JSON Schema counts code points, not UTF-16 units as maxLength would.
            validate: (name) => {
              const length = [...name].length;
              if (length < NAME_MIN) return words["field.name.required"];
              if (length > NAME_MAX) return fill(words["field.name.too-long"], { max: NAME_MAX });
            },
          })}
        />
        {/* Always rendered and never hidden, so a screen reader announces an error when it appears (OP-444). */}
        <p id="example-name-error" aria-live="polite" className="text-sm text-destructive">
          {fieldError}
        </p>
      </div>
      {error && !onName && error.kind !== "conflict" && error.status !== 404 && <ProblemState error={error} onRetry={action.retry} />}
      <DialogFooter>
        {cancel ? (
          <Button type="button" variant="outline" onClick={cancel.onClick}>
            {cancel.label}
          </Button>
        ) : (
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {words["action.cancel"]}
            </Button>
          </DialogClose>
        )}
        <Button type="submit" disabled={action.isPending} aria-busy={action.isPending || undefined}>
          {action.isPending ? words["action.busy"] : submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
