"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type SessionState = {
  authenticated: boolean;
  account?: { identifier: string };
};

export default function HomePage() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [devices, setDevices] = useState<unknown[] | null>(null);
  const [showConnectForm, setShowConnectForm] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/session", { cache: "no-store" });
      const data = (await response.json()) as SessionState;
      setSession(data);
    } catch {
      setSession({ authenticated: false });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage("");
    setDevices(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password })
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setMessage(data.error ?? "ورود ناموفق بود.");
        return;
      }

      setPassword("");
      setMessage("اتصال حساب OnTime2 با موفقیت برقرار شد.");
      setShowConnectForm(false);
      await loadSession();
    } catch {
      setMessage("ارتباط با سرور برقرار نشد.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDisconnect() {
    const confirmed = window.confirm(
      "اتصال OnTime2 و اطلاعات ورود رمزنگاری‌شده از سرور حذف شود؟"
    );
    if (!confirmed) return;

    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/disconnect", { method: "POST" });
      if (!response.ok) {
        setMessage("حذف اتصال ناموفق بود. دوباره تلاش کنید.");
        return;
      }
      setSession({ authenticated: false });
      setDevices(null);
      setIdentifier("");
      setMessage("اتصال و اطلاعات ذخیره‌شده حذف شد.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    setSubmitting(true);
    setMessage("");
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setSession({ authenticated: false });
      setDevices(null);
      setIdentifier("");
      setMessage("از پنل خارج شدید.");
    } finally {
      setSubmitting(false);
    }
  }

  async function loadDevices() {
    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch("/api/fleet/devices", { cache: "no-store" });
      const data = await response.json();

      if (!response.ok) {
        setMessage(data.error ?? "دریافت فهرست خودروها ناموفق بود.");
        return;
      }

      const rows = Array.isArray(data) ? data : data?.data ?? data?.items ?? [];
      setDevices(Array.isArray(rows) ? rows : []);
      setMessage("اطلاعات ناوگان با موفقیت دریافت شد.");
    } catch {
      setMessage("دریافت اطلاعات ناوگان ناموفق بود.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="shell">
        <div className="panel loading-panel">در حال بررسی وضعیت اتصال…</div>
      </main>
    );
  }

  const connected = Boolean(session?.authenticated);

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Fleet Intelligence">
          <span className="brand-mark">F</span>
          <span>
            <strong>Fleet Intelligence</strong>
            <small>ON-TIME FLEET CONNECTOR</small>
          </span>
        </a>
        <span className="secure-label"><span className="secure-dot" /> اتصال امن</span>
      </header>

      <section className="hero">
        <div className="eyebrow">مدیریت هوشمند ناوگان</div>
        <h1>همه‌چیز از یک اتصال شروع می‌شود.</h1>
        <p>
          حساب OnTime2 خود را متصل کنید تا دستیار هوشمند بتواند اطلاعات ناوگان شما
          را با دسترسی اختصاصی و امن دریافت کند.
        </p>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">حساب کاربری</div>
            <h2>{connected ? "حساب شما متصل است" : "اتصال به OnTime2"}</h2>
          </div>
          <span className={connected ? "status status-online" : "status status-offline"}>
            <span /> {connected ? "متصل" : "نیازمند اتصال"}
          </span>
        </div>

        {connected && !showConnectForm ? (
          <div className="connected-state">
            <div className="account-row">
              <div className="account-icon">↗</div>
              <div className="account-copy">
                <strong>حساب OnTime2</strong>
                <span>{session?.account?.identifier}</span>
              </div>
              <span className="verified">تأیید شده</span>
            </div>

            <div className="security-note">
              <span className="lock-icon">⌑</span>
              <span>
                اطلاعات ورود و توکن شما به‌صورت رمزنگاری‌شده روی سرور نگهداری
                می‌شوند. پیش از درخواست بعدی، توکن منقضی‌شده به‌صورت خودکار
                با ورود مجدد جایگزین می‌شود.
              </span>
            </div>

            <div className="action-row">
              <button className="button button-primary" onClick={loadDevices} disabled={submitting}>
                {submitting ? "در حال دریافت…" : "بررسی اتصال و خودروها"}
              </button>
              <button className="button button-quiet" onClick={() => setShowConnectForm(true)}>
                تغییر حساب
              </button>
              <button className="button button-quiet" onClick={handleLogout} disabled={submitting}>
                خروج
              </button>
              <button className="button button-danger" onClick={handleDisconnect} disabled={submitting}>
                قطع اتصال و حذف اطلاعات
              </button>
            </div>

            {devices && (
              <div className="device-summary">
                <div>
                  <strong>{devices.length.toLocaleString("fa-IR")}</strong>
                  <span>خودرو / دستگاه دریافت‌شده</span>
                </div>
                <span className="device-status">API پاسخ‌گو است</span>
              </div>
            )}
          </div>
        ) : (
          <form className="login-form" onSubmit={handleLogin}>
            <label htmlFor="identifier">ایمیل یا شماره موبایل حساب OnTime2</label>
            <input
              id="identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              placeholder="مثلاً 0912… یا name@example.com"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
              minLength={5}
            />

            <label htmlFor="password">رمز عبور OnTime2</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="رمز عبور حساب خود را وارد کنید"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />

            <div className="form-footnote">
              <span className="lock-icon">⌑</span>
              رمز عبور فقط برای اتصال به حساب شما استفاده و به‌صورت رمزنگاری‌شده
              ذخیره می‌شود؛ در مرورگر یا گزارش‌های سیستم نگهداری نمی‌شود.
            </div>

            <button className="button button-primary button-wide" type="submit" disabled={submitting}>
              {submitting ? "در حال اتصال امن…" : connected ? "ذخیره و اتصال حساب جدید" : "اتصال امن حساب"}
              <span aria-hidden="true">←</span>
            </button>
            {connected && (
              <button
                className="button button-quiet button-wide"
                type="button"
                onClick={() => setShowConnectForm(false)}
              >
                انصراف
              </button>
            )}
          </form>
        )}

        {message && <div className="message" role="status">{message}</div>}
      </section>

      <footer className="footer">
        <span>Fleet Intelligence</span>
        <span>اعتبارنامه‌ها خارج از مرورگر و به‌صورت رمزنگاری‌شده نگهداری می‌شوند.</span>
      </footer>
    </main>
  );
}
