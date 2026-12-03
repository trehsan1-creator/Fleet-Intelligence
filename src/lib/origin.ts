import "server-only";
import type { NextRequest } from "next/server";

export function hasAllowedOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const configuredOrigin = process.env.APP_ORIGIN;
  const expected = configuredOrigin
    ? new URL(configuredOrigin).origin
    : new URL(request.url).origin;

  try {
    return new URL(origin).origin === expected;
  } catch {
    return false;
  }
}
