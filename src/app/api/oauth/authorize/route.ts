import { NextRequest, NextResponse } from "next/server";
import {
  createOAuthAuthorizationCode,
  getOAuthClient,
  mcpResourceUri,
  oauthClientAllowsRedirect,
  OAUTH_SCOPE
} from "@/lib/oauth-service";
import { resolveAppSession } from "@/lib/account-service";
import { SESSION_COOKIE_NAME } from "@/lib/session";
import { hasAllowedOrigin } from "@/lib/origin";

export const runtime = "nodejs";

const safeState = (value: string) => value.length > 0 && value.length <= 2048 && !/[\u0000-\u001F\u007F]/.test(value);

export async function POST(request: NextRequest) {
  if (!hasAllowedOrigin(request)) {
    return NextResponse.json({ error: "مبدأ درخواست مجاز نیست." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
  }

  const clientId = typeof body.client_id === "string" ? body.client_id : "";
  const redirectUri = typeof body.redirect_uri === "string" ? body.redirect_uri : "";
  const state = typeof body.state === "string" ? body.state : "";
  const resource = typeof body.resource === "string" ? body.resource : mcpResourceUri();
  const codeChallenge = typeof body.code_challenge === "string" ? body.code_challenge : "";
  const challengeMethod = body.code_challenge_method;
  const decision = body.decision;

  if (
    !clientId ||
    !redirectUri ||
    !safeState(state) ||
    resource !== mcpResourceUri() ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge) ||
    challengeMethod !== "S256" ||
    (decision !== "approve" && decision !== "deny")
  ) {
    return NextResponse.json({ error: "پارامترهای درخواست مجوز نامعتبر است." }, { status: 400 });
  }

  const rawSession = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!rawSession) {
    return NextResponse.json({ error: "ابتدا وارد حساب OnTime2 شوید." }, { status: 401 });
  }

  const session = await resolveAppSession(rawSession);
  if (!session) {
    return NextResponse.json({ error: "نشست ورود منقضی شده است. دوباره وارد شوید." }, { status: 401 });
  }

  const client = await getOAuthClient(clientId);
  if (!client || !oauthClientAllowsRedirect(client, redirectUri)) {
    return NextResponse.json({ error: "کلاینت یا آدرس بازگشت معتبر نیست." }, { status: 400 });
  }

  const target = new URL(redirectUri);
  if (decision === "deny") {
    target.searchParams.set("error", "access_denied");
    target.searchParams.set("error_description", "The user denied the authorization request.");
    target.searchParams.set("state", state);
    return NextResponse.json({ redirectUrl: target.toString() });
  }

  const code = await createOAuthAuthorizationCode({
    clientId,
    accountId: session.accountId,
    redirectUri,
    resource,
    scope: OAUTH_SCOPE,
    codeChallenge
  });

  target.searchParams.set("code", code);
  target.searchParams.set("state", state);
  return NextResponse.json({ redirectUrl: target.toString() }, {
    headers: { "Cache-Control": "no-store" }
  });
}
