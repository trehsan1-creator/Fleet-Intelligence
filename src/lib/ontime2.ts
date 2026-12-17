import "server-only";

const API_BASE = (
  process.env.ONTIME2_API_BASE_URL ?? "https://api.radyabarena.ir"
).replace(/\/+$/, "");

export class OnTime2Error extends Error {
  constructor(
    message: string,
    public readonly code: "INVALID_CREDENTIALS" | "UPSTREAM_ERROR" | "TOKEN_MISSING"
  ) {
    super(message);
    this.name = "OnTime2Error";
  }
}

export function normalizeIdentifier(value: string): string {
  const trimmed = value.trim()
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));

  return trimmed.includes("@")
    ? trimmed.toLowerCase()
    : trimmed.replace(/[\s()-]/g, "");
}

function tokenExpiry(accessToken: string): Date | null {
  try {
    const payloadPart = accessToken.split(".")[1];
    if (!payloadPart) return null;
    const payload = JSON.parse(
      Buffer.from(payloadPart, "base64url").toString("utf8")
    ) as { exp?: unknown };

    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
      return null;
    }
    return new Date(payload.exp * 1000);
  } catch {
    return null;
  }
}

export async function signInToOnTime2(
  identifierInput: string,
  password: string
): Promise<{ accessToken: string; expiresAt: Date | null; userId: number | null }> {
  const identifier = normalizeIdentifier(identifierInput);
  const isEmail = identifier.includes("@");
  const body = isEmail
    ? { email: identifier, password, useOTP: false }
    : { phoneNumber: identifier, password, useOTP: false };

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/v1/Auth/SignIn`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Accept-Language": "fa-IR"
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw new OnTime2Error(
      "سرویس OnTime2 در دسترس نیست؛ کمی بعد دوباره تلاش کنید.",
      "UPSTREAM_ERROR"
    );
  }

  const payload = await response.json().catch(() => null) as
    | { tokens?: { accessToken?: unknown }; userDetails?: { id?: unknown } }
    | null;

  if (response.status === 401 || response.status === 400) {
    throw new OnTime2Error(
      "اطلاعات ورود OnTime2 صحیح نیست.",
      "INVALID_CREDENTIALS"
    );
  }

  if (!response.ok) {
    throw new OnTime2Error(
      "ورود به OnTime2 ناموفق بود. لطفاً بعداً دوباره تلاش کنید.",
      "UPSTREAM_ERROR"
    );
  }

  const accessToken = payload?.tokens?.accessToken;
  if (typeof accessToken !== "string" || accessToken.length < 20) {
    throw new OnTime2Error(
      "پاسخ ورود OnTime2 فاقد access token معتبر است.",
      "TOKEN_MISSING"
    );
  }

  const rawUserId = payload?.userDetails?.id;
  const userId = typeof rawUserId === "number" && Number.isInteger(rawUserId) && rawUserId > 0 && rawUserId <= 2147483647 ? rawUserId : null;
  return { accessToken, expiresAt: tokenExpiry(accessToken), userId };
}

export async function callOnTime2(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("Accept-Language", "fa-IR");
  if (!headers.has("Accept")) headers.set("Accept", "application/json");

  return fetch(`${API_BASE}${path.startsWith("/") ? path : `/${path}`}`, {
    ...init,
    headers,
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(20000)
  });
}
