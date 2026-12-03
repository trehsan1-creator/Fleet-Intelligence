import { NextRequest, NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/session";
import { requestOnTime2 } from "@/lib/account-service";

export const runtime = "nodejs";

function positiveInt(value: string | null, fallback: number, max: number) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

export async function GET(request: NextRequest) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: "ابتدا وارد پنل شوید." }, { status: 401 });
  }

  const pageNumber = positiveInt(request.nextUrl.searchParams.get("pageNumber"), 1, 100000);
  const pageSize = positiveInt(request.nextUrl.searchParams.get("pageSize"), 100, 100);

  try {
    const upstream = await requestOnTime2(
      session.accountId,
      `/v1/Devices?pageNumber=${pageNumber}&pageSize=${pageSize}`
    );

    const payload = await upstream.json().catch(() => null) as
      | { count?: unknown; devices?: unknown }
      | null;

    if (!upstream.ok) {
      return NextResponse.json(
        { error: "دریافت فهرست دستگاه‌ها از OnTime2 ناموفق بود.", upstreamStatus: upstream.status },
        { status: upstream.status }
      );
    }

    const devices = Array.isArray(payload?.devices) ? payload.devices : [];
    const count = typeof payload?.count === "number"
      ? payload.count
      : devices.length;

    return NextResponse.json(
      { count, pageNumber, pageSize, devices },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "دریافت اطلاعات ناوگان از OnTime2 ناموفق بود." },
      { status: 502 }
    );
  }
}
