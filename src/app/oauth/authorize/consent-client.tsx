"use client";

import { useState } from "react";

type Props = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string;
  resource: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  accountLabel: string;
};

export default function ConsentClient(props: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function decide(decision: "approve" | "deny") {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...props,
          decision
        })
      });
      const data = await response.json() as { redirectUrl?: string; error?: string };
      if (!response.ok || !data.redirectUrl) {
        setError(data.error ?? "انجام درخواست اتصال ناموفق بود.");
        return;
      }
      window.location.assign(data.redirectUrl);
    } catch {
      setError("ارتباط با سرور برقرار نشد. دوباره تلاش کنید.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell">
      <section className="panel" style={{ maxWidth: 620, margin: "10vh auto", padding: 32 }}>
        <div className="eyebrow">اتصال امن حساب</div>
        <h1 style={{ marginTop: 10 }}>اتصال Farzam Intelligence</h1>
        <p style={{ lineHeight: 1.9 }}>
          برنامه <strong>{props.clientName}</strong> درخواست دسترسی به اطلاعات ناوگان
          حساب OnTime2 شما را دارد.
        </p>
        <div className="security-note" style={{ marginTop: 24 }}>
          <span className="lock-icon">⌑</span>
          <span>حساب انتخاب‌شده: <strong>{props.accountLabel}</strong></span>
        </div>
        <div style={{ marginTop: 24, padding: 18, border: "1px solid var(--border, #dce3eb)", borderRadius: 16 }}>
          <strong>دسترسی درخواستی</strong>
          <p style={{ marginBottom: 0, lineHeight: 1.9 }}>
            مشاهده فهرست دستگاه‌ها، وضعیت خودروها، آخرین موقعیت GPS و گزارش‌های عملیاتی.
            این اتصال در حال حاضر فقط خواندنی است و امکان ارسال فرمان به خودروها را ندارد.
          </p>
        </div>
        <p style={{ marginTop: 18, color: "var(--muted, #64748b)", fontSize: 13 }}>
          مقصد بازگشت: <span dir="ltr">{new URL(props.redirectUri).hostname}</span>
        </p>
        {error && <div className="message" role="alert">{error}</div>}
        <div style={{ display: "flex", gap: 12, marginTop: 24, flexWrap: "wrap" }}>
          <button className="button button-primary" type="button" disabled={loading} onClick={() => decide("approve")}>
            {loading ? "در حال اتصال…" : "اجازه دسترسی"}
          </button>
          <button className="button button-quiet" type="button" disabled={loading} onClick={() => decide("deny")}>
            رد درخواست
          </button>
        </div>
      </section>
    </main>
  );
}
