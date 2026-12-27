export function check(ok, msg = "INVALID") {
  if (!ok) throw new PublicError(msg);
}
export class PublicError extends Error {}
