import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/session";
import { requestOnTime2 } from "@/lib/account-service";

export const runtime = "nodejs";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: "ابتدا وارد پنل شوید." }, { status: 401 });
  }

  try {
    const upstream = await requestOnTime2(
      session.accountId,
      "/v1/Devices?pageNumber=1&pageSize=10"
    );
    const body = await upstream.text();

    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store"
      }
    });
  } catch {
    return NextResponse.json(
      { error: "دریافت اطلاعات ناوگان از OnTime2 ناموفق بود." },
      { status: 502 }
    );
  }
}
