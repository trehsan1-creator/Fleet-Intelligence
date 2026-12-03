"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type SessionState = {
  authenticated: boolean;
  account?: { identifier: string };
};

type FleetDevice = {
  id: string | number;
  name?: string | null;
  nickname?: string | null;
  carPlate?: string | null;
  carModel?: string | null;
  status?: number | null;
  lastFixTime?: string | null;
  lastUpdate?: string | null;
  isActive?: boolean | null;
};

type DeviceList = {
  count: number;
  pageNumber: number;
  pageSize: number;
  devices: FleetDevice[];
};

const STATUS: Record<number, { label: string; tone: string }> = {
  0: { label: "نامشخص", tone: "unknown" },
  1: { label: "خاموش", tone: "off" },
  2: { label: "روشن · متوقف", tone: "idle" },
  3: { label: "در حال حرکت", tone: "moving" },
  4: { label: "قطع ارتباط", tone: "disconnected" }
};

function formatDate(value?: string | null) {
  if (!value) return "نامشخص";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "نامشخص";
  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(date);
}

export default function HomePage() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [fleet, setFleet] = useState<DeviceList | null>(null);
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
    setFleet(null);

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
      setFleet(null);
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
      setFleet(null);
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
      const response = await fetch("/api/fleet/devices?pageNumber=1&pageSize=100", {
        cache: "no-store"
      });
      const data = await response.json();

      if (!response.ok) {
        setMessage(data.error ?? "دریافت فهرست خودروها ناموفق بود.");
        return;
      }

      const rows = Array.isArray(data?.devices) ? data.devices : [];
      setFleet({
        count: Number(data?.count ?? rows.length),
        pageNumber: Number(data?.pageNumber ?? 1),
        pageSize: Number(data?.pageSize ?? rows.length),
        devices: rows
      });
      setMessage(rows.length
        ? "فهرست ناوگان با موفقیت دریافت شد."
        : "اتصال برقرار است، اما دستگاهی در پاسخ API برنگشت.");
    } catch {
      setMessage("دریافت اطلاعات ناوگان ناموفق بود.");
    } finally {
      setSubmitting(false);
    }
  }

  const connected = Boolean(session?.authenticated);
  const counts = fleet?.devices.reduce((acc, device) => {
    const status = typeof device.status === "number" ? device.status : 0;
    acc[status] = (acc[status] ?? 0) + 1;
    return acc;
  }, {} as Record<number, number>) ?? {};

  if (loading) {
    return (
      <main className="shell">
        <div className="panel loading-panel">در حال بررسی وضعیت اتصال…</div>
      </main>
    );
  }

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
                {submitting ? "در حال دریافت…" : "به‌روزرسانی ناوگان"}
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

            {fleet && (
              <section className="fleet-section" aria-live="polite">
                <div className="fleet-heading">
                  <div>
                    <div className="section-kicker">وضعیت عملیاتی</div>
                    <h3>نمای کلی ناوگان</h3>
                  </div>
                  <span className="fleet-total">{fleet.count.toLocaleString("fa-IR")} دستگاه</span>
                </div>

                <div className="fleet-stats">
                  <div className="fleet-stat">
                    <strong>{fleet.count.toLocaleString("fa-IR")}</strong>
                    <span>کل دستگاه‌ها</span>
                  </div>
                  <div className="fleet-stat moving">
                    <strong>{(counts[3] ?? 0).toLocaleString("fa-IR")}</strong>
                    <span>در حال حرکت</span>
                  </div>
                  <div className="fleet-stat idle">
                    <strong>{(counts[2] ?? 0).toLocaleString("fa-IR")}</strong>
                    <span>روشن و متوقف</span>
                  </div>
                  <div className="fleet-stat off">
                    <strong>{(counts[1] ?? 0).toLocaleString("fa-IR")}</strong>
                    <span>خاموش</span>
                  </div>
                  <div className="fleet-stat disconnected">
                    <strong>{(counts[4] ?? 0).toLocaleString("fa-IR")}</strong>
                    <span>قطع ارتباط</span>
                  </div>
                </div>

                <div className="device-list-heading">
                  <h3>دستگاه‌ها</h3>
                  <span>{fleet.devices.length.toLocaleString("fa-IR")} مورد دریافت‌شده</span>
                </div>

                <div className="device-list">
                  {fleet.devices.map((device) => {
                    const status = STATUS[typeof device.status === "number" ? device.status : 0];
                    const label = device.nickname || device.name || `دستگاه ${device.id}`;
                    return (
                      <article className="device-card" key={String(device.id)}>
                        <div className="device-main">
                          <div className="device-icon">⌁</div>
                          <div className="device-copy">
                            <strong>{label}</strong>
                            <span>
                              {[device.carModel, device.carPlate].filter(Boolean).join(" · ") || "مشخصات خودرو ثبت نشده"}
                            </span>
                          </div>
                          <span className={`device-pill ${status.tone}`}>{status.label}</span>
                        </div>
                        <div className="device-meta">
                          <span>آخرین به‌روزرسانی: {formatDate(device.lastFixTime || device.lastUpdate)}</span>
                          {device.isActive === false && <span className="inactive-label">غیرفعال</span>}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {fleet.devices.length < fleet.count && (
                  <p className="list-note">
                    فعلاً {fleet.devices.length.toLocaleString("fa-IR")} مورد از {fleet.count.toLocaleString("fa-IR")} دستگاه دریافت شده است.
                  </p>
                )}
              </section>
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
