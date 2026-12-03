import "server-only";
import { cookies } from "next/headers";
import {
  maskIdentifier,
  resolveAppSession
} from "@/lib/account-service";

export const SESSION_COOKIE_NAME = "fleet_session";

export async function getCurrentSession() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const session = await resolveAppSession(rawToken);
  if (!session) return null;

  return {
    accountId: session.accountId,
    identifierMasked: maskIdentifier(session.identifier)
  };
}
