// How a page shows a change or a read that is still going (Share dialog, People).

/** A busy button keeps the focus and says it is disabled; `disabled` would drop a keyboard user out of a dialog. */
export const off = (busy: boolean) => ({ "aria-disabled": busy || undefined, className: "aria-disabled:cursor-default aria-disabled:opacity-50" });

type Query = { isError: boolean; isPending: boolean; isFetching: boolean };
/** A failed read being read again is loading; a loaded one being read again keeps what it showed. */
export const phase = ({ isError, isPending, isFetching }: Query) =>
  isPending || (isError && isFetching) ? "loading" : isError ? "failed" : "loaded";
