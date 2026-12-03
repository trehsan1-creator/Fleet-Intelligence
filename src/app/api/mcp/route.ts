import { createMcpHandler } from "@modelcontextprotocol/server";
import { resolveMcpApiKey } from "@/lib/account-service";
import { resolveOAuthAccessToken } from "@/lib/oauth-service";
import { createFleetMcpServer } from "@/lib/mcp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleMcpRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { Allow: "GET, POST, DELETE, OPTIONS" }
    });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const bearerToken = match?.[1]?.trim() ?? "";

  let identity: { accountId: string } | null = null;
  if (bearerToken) {
    try {
      if (bearerToken.startsWith("fi_live_")) {
        identity = await resolveMcpApiKey(bearerToken);
      } else if (bearerToken.startsWith("fi_at_")) {
        identity = await resolveOAuthAccessToken(bearerToken);
      }
    } catch {
      return new Response(
        JSON.stringify({ error: "سرویس احراز هویت MCP موقتاً در دسترس نیست." }),
        {
          status: 503,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }
      );
    }
  }

  // Unauthenticated clients may discover tool metadata. Protected tool calls
  // return an MCP OAuth challenge, which lets ChatGPT start account linking.
  const handler = createMcpHandler(() =>
    createFleetMcpServer(identity?.accountId ?? null)
  );
  return handler.fetch(request);
}

export const POST = handleMcpRequest;
export const GET = handleMcpRequest;
export const DELETE = handleMcpRequest;

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { Allow: "GET, POST, DELETE, OPTIONS" }
  });
}
