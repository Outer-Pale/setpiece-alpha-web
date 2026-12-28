import { ApiError } from "./problem";

// If-Match is the ETag header exactly as the server sent it, never built from
// the body's version (AF-20, R2). Only readEtag makes an Etag, so a change
// cannot be sent without a read. The one exception is a list of what someone
// owns: an admin can't read those items, so its versions stand for their ETags.
export type Etag = string & { readonly __brand: "Etag" };
export type WithEtag<T> = { data: T; etag: Etag };

export function readEtag(response: Response): Etag {
  const etag = response.headers.get("etag");
  if (!etag) throw new ApiError({ kind: "unknown", status: response.status, code: "missing-etag" });
  return etag as Etag;
}

export const etagOfListed = ({ version }: { version: number }): Etag => `"${version}"` as Etag;
