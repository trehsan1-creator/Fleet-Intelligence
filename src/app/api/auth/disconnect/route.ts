import { NextRequest, NextResponse } from "next/server";
import { disconnectOnTime2Account } from "@/lib/account-service";
import { hasAllowedOrigin } from "@/lib/origin";
import { getCurrentSession, SESSION_COOKIE_NAME } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!hasAllowedOrigin(request)) {
    return NextResponse.json({ error: "مبدأ درخواست مجاز نیست." }, { status: 403 });
  }

  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: "نشست معتبر نیست." }, { status: 401 });
  }

  await disconnectOnTime2Account(session.accountId);

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0
  });
  return response;
}
