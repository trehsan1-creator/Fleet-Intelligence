import { NextRequest, NextResponse } from "next/server";
import {
  exchangeOAuthAuthorizationCode,
  mcpResourceUri,
  refreshOAuthToken
} from "@/lib/oauth-service";

export const runtime = "nodejs";

function oauthError(error: string, status = 400) {
  return NextResponse.json({ error }, {
    status,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache"
    }
  });
}

export async function POST(request: NextRequest) {
  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await request.text());
  } catch {
    return oauthError("invalid_request");
  }

  const grantType = form.get("grant_type");
  const clientId = form.get("client_id") ?? "";
  const resource = form.get("resource") ?? mcpResourceUri();

  if (!clientId || resource !== mcpResourceUri()) {
    return oauthError("invalid_request");
  }

  try {
    if (grantType === "authorization_code") {
      const code = form.get("code") ?? "";
      const redirectUri = form.get("redirect_uri") ?? "";
      const codeVerifier = form.get("code_verifier") ?? "";
      if (!code || !redirectUri || !codeVerifier) return oauthError("invalid_request");

      const tokens = await exchangeOAuthAuthorizationCode({
        code,
        clientId,
        redirectUri,
        codeVerifier,
        resource
      });

      return tokens
        ? NextResponse.json(tokens, {
            headers: { "Cache-Control": "no-store", Pragma: "no-cache" }
          })
        : oauthError("invalid_grant");
    }

    if (grantType === "refresh_token") {
      const refreshToken = form.get("refresh_token") ?? "";
      if (!refreshToken) return oauthError("invalid_request");

      const tokens = await refreshOAuthToken({
        refreshToken,
        clientId,
        resource
      });

      return tokens
        ? NextResponse.json(tokens, {
            headers: { "Cache-Control": "no-store", Pragma: "no-cache" }
          })
        : oauthError("invalid_grant");
    }

    return oauthError("unsupported_grant_type");
  } catch {
    return oauthError("server_error", 500);
  }
}
