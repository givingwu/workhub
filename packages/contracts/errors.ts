export function check(ok: unknown, msg: string | null = "INVALID"): asserts ok {
  if (!ok) throw new PublicError(msg ?? "INVALID");
}
export class PublicError extends Error {}
