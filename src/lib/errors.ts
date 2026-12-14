import { IcaError } from "@immich-community-apps/sdk";

export function describeError(e: unknown): string {
  if (e instanceof IcaError) {
    if (e.code === "permission_denied") return `Immich said no: ${e.message}`;
    if (e.code === "not_found") return "Immich couldn't find that. Maybe it was deleted?";
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}
