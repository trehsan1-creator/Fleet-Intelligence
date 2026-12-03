import { NextRequest, NextResponse } from "next/server";
import { revokeOAuthToken } from "@/lib/oauth-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const form = new URLSearchParams(await request.text());
  const token = form.get("token");
  if (token) {
    await revokeOAuthToken(token).catch(() => undefined);
  }

  return new NextResponse(null, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache"
    }
  });
}
