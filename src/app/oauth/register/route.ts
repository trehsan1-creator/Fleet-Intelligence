import { NextRequest, NextResponse } from "next/server";
import { registerOAuthClient } from "@/lib/oauth-service";

export const runtime = "nodejs";

function validRedirectUri(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname));
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_client_metadata" }, { status: 400 });
  }

  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  const grantTypes = Array.isArray(body.grant_types) ? body.grant_types : ["authorization_code"];
  const responseTypes = Array.isArray(body.response_types) ? body.response_types : ["code"];
  const authMethod = typeof body.token_endpoint_auth_method === "string"
    ? body.token_endpoint_auth_method
    : "none";

  if (
    redirectUris.length < 1 ||
    redirectUris.length > 10 ||
    !redirectUris.every(validRedirectUri) ||
    !grantTypes.includes("authorization_code") ||
    !responseTypes.includes("code") ||
    authMethod !== "none"
  ) {
    return NextResponse.json({ error: "invalid_client_metadata" }, { status: 400 });
  }

  try {
    const client = await registerOAuthClient({
      clientName: typeof body.client_name === "string" ? body.client_name : "MCP client",
      redirectUris: redirectUris as string[]
    });

    return NextResponse.json({
      client_id: client.clientId,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: client.grantTypes,
      response_types: client.responseTypes,
      token_endpoint_auth_method: client.tokenEndpointAuthMethod
    }, {
      status: 201,
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
