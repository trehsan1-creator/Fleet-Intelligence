import { NextResponse } from "next/server";
import { oauthBaseUrl } from "@/lib/oauth-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const issuer = oauthBaseUrl();
  return NextResponse.json({
    issuer,
    authorization_endpoint: \`\${issuer}/oauth/authorize\`,
    token_endpoint: \`\${issuer}/oauth/token\`,
    registration_endpoint: \`\${issuer}/oauth/register\`,
    revocation_endpoint: \`\${issuer}/oauth/revoke\`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["fleet.read"]
  }, {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
}
