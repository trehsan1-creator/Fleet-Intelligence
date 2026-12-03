import { NextResponse } from "next/server";
import { mcpResourceUri, oauthBaseUrl } from "@/lib/oauth-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    resource: mcpResourceUri(),
    authorization_servers: [oauthBaseUrl()],
    scopes_supported: ["fleet.read"],
    bearer_methods_supported: ["header"],
    resource_documentation: "https://fleet-intelligence-kt08.onrender.com"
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
