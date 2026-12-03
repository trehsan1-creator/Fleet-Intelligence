import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  connectOnTime2Account,
  createAppSession
} from "@/lib/account-service";
import { OnTime2Error } from "@/lib/ontime2";
import { SESSION_COOKIE_NAME } from "@/lib/session";

export const runtime = "nodejs";

const loginSchema = z.object({
  identifier: z.string().trim().min(5).max(254),
  password: z.string().min(1).max(256)
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "ایمیل/شماره موبایل و رمز عبور را کامل وارد کنید." },
      { status: 400 }
    );
  }

  try {
    const account = await connectOnTime2Account(
      parsed.data.identifier,
      parsed.data.password
    );
    const session = await createAppSession(account.id);

    const response = NextResponse.json({ ok: true });
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: session.rawToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: session.expiresAt
    });
    return response;
  } catch (error) {
    if (error instanceof OnTime2Error) {
      const status = error.code === "INVALID_CREDENTIALS" ? 401 : 502;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json(
      { error: "اتصال امن برقرار نشد. تنظیمات سرور را بررسی کنید." },
      { status: 500 }
    );
  }
}
