import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  connectOnTime2Account,
  createAppSession
} from "@/lib/account-service";
import { hashLoginAttempt } from "@/lib/crypto";
import { OnTime2Error, normalizeIdentifier } from "@/lib/ontime2";
import {
  assertLoginAllowed,
  clearLoginFailures,
  LoginRateLimitError,
  recordLoginFailure
} from "@/lib/login-throttle";
import { hasAllowedOrigin } from "@/lib/origin";
import { SESSION_COOKIE_NAME } from "@/lib/session";

export const runtime = "nodejs";

const loginSchema = z.object({
  identifier: z.string().trim().min(5).max(254),
  password: z.string().min(1).max(256)
});

export async function POST(request: NextRequest) {
  if (!hasAllowedOrigin(request)) {
    return NextResponse.json({ error: "مبدأ درخواست مجاز نیست." }, { status: 403 });
  }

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

  const normalizedIdentifier = normalizeIdentifier(parsed.data.identifier);
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const throttleKey = hashLoginAttempt(normalizedIdentifier, ipAddress);

  try {
    await assertLoginAllowed(throttleKey);
  } catch (error) {
    if (error instanceof LoginRateLimitError) {
      return NextResponse.json(
        { error: "تلاش‌های ورود بیش از حد مجاز است. کمی بعد دوباره امتحان کنید." },
        {
          status: 429,
          headers: { "Retry-After": String(error.retryAfterSeconds) }
        }
      );
    }
    return NextResponse.json({ error: "بررسی امنیتی ورود ناموفق بود." }, { status: 500 });
  }

  try {
    const account = await connectOnTime2Account(
      normalizedIdentifier,
      parsed.data.password
    );
    await clearLoginFailures(throttleKey);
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
      if (error.code === "INVALID_CREDENTIALS") {
        await recordLoginFailure(throttleKey);
        return NextResponse.json({ error: error.message }, { status: 401 });
      }
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    return NextResponse.json(
      { error: "اتصال امن برقرار نشد. تنظیمات سرور را بررسی کنید." },
      { status: 500 }
    );
  }
}
