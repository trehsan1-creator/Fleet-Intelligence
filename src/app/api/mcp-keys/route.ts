import { NextRequest, NextResponse } from "next/server";
import {
  getMcpApiKeyInfo,
  revokeMcpApiKey,
  rotateMcpApiKey
} from "@/lib/account-service";
import { hasAllowedOrigin } from "@/lib/origin";
import { getCurrentSession } from "@/lib/session";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: "ابتدا وارد پنل شوید." }, { status: 401, headers: noStore });
  }

  try {
    const keyInfo = await getMcpApiKeyInfo(session.accountId);
    return NextResponse.json(keyInfo, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "دریافت وضعیت کلید اتصال ناموفق بود." }, { status: 500, headers: noStore });
  }
}

export async function POST(request: NextRequest) {
  if (!hasAllowedOrigin(request)) {
    return NextResponse.json({ error: "مبدأ درخواست مجاز نیست." }, { status: 403, headers: noStore });
  }

  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: "ابتدا وارد پنل شوید." }, { status: 401, headers: noStore });
  }

  try {
    // The raw key is returned exactly once. Only its SHA-256 hash is stored.
    const result = await rotateMcpApiKey(session.accountId);
    return NextResponse.json(result, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "ساخت کلید اتصال ناموفق بود." }, { status: 500, headers: noStore });
  }
}

export async function DELETE(request: NextRequest) {
  if (!hasAllowedOrigin(request)) {
    return NextResponse.json({ error: "مبدأ درخواست مجاز نیست." }, { status: 403, headers: noStore });
  }

  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: "ابتدا وارد پنل شوید." }, { status: 401, headers: noStore });
  }

  try {
    await revokeMcpApiKey(session.accountId);
    return NextResponse.json({ ok: true, hasApiKey: false }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "لغو کلید اتصال ناموفق بود." }, { status: 500, headers: noStore });
  }
}
