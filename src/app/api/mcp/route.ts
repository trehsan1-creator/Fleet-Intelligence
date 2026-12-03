import { createMcpHandler } from "@modelcontextprotocol/server";
import { resolveMcpApiKey } from "@/lib/account-service";
import { createFleetMcpServer } from "@/lib/mcp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const unauthorized = () => new Response(
  JSON.stringify({ error: "کلید MCP معتبر نیست یا ارسال نشده است." }),
  {
    status: 401,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "WWW-Authenticate": 'Bearer realm="Fleet Intelligence MCP"'
    }
  }
);

async function handleMcpRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { Allow: "GET, POST, DELETE, OPTIONS" }
    });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const apiKey = match?.[1]?.trim();

  if (!apiKey) return unauthorized();

  let identity: { accountId: string } | null = null;
  try {
    identity = await resolveMcpApiKey(apiKey);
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

  if (!identity) return unauthorized();

  // A fresh stateless MCP server is created for this authenticated account/request.
  const handler = createMcpHandler(() => createFleetMcpServer(identity.accountId));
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
