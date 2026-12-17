import { ContactError } from "@/contacts";
import { fail } from "@/lib/http";

export function contactError(e: unknown): Response {
  if (e instanceof ContactError) {
    switch (e.code) {
      case "messaging_disabled":
        return fail("feature_disabled", 503, { detail: e.code });
      case "consent_required":
      case "location_not_authorized":
        return fail("forbidden", 403, { detail: e.code });
      case "not_found":
        return fail("not_found", 404);
      case "duplicate_contact":
      case "already_canceled":
      case "invalid_state":
      case "body_changed":
        return fail("conflict", 409, { detail: e.code });
      default:
        return fail("bad_request", 400, { detail: e.code });
    }
  }
  throw e;
}
