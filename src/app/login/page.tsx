"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { computeDeviceFingerprint } from "@/components/ui";
import { AdminBrandMark } from "@/components/admin-brand-mark";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next") || "/";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

  const [step, setStep] = useState<"credentials" | "totp">("credentials");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockInfo, setLockInfo] = useState("");
  const [succeeded, setSucceeded] = useState(false);

  /* بصمة الجهاز تُحسب مسبقًا وتُرفض الأجهزة غير المعتمدة إن كان الحظر مفعلًا */
  const [fingerprint, setFingerprint] = useState("");
  useEffect(() => {
    computeDeviceFingerprint().then(setFingerprint).catch(() => {});
  }, []);

  const submitCredentials = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError("");
      setLockInfo("");
      setBusy(true);
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password, fingerprint }),
        });
        const data = await res.json();
        if (res.status === 429) {
          setLockInfo(data.error || "تم حظر المحاولات مؤقتًا.. انتظر ثم أعد المحاولة");
          return;
        }
        if (!res.ok) {
          setError(data.error || "بيانات الدخول غير صحيحة");
          return;
        }
        if (data.next === "setup2fa") {
          router.push("/setup/2fa");
          return;
        }
        if (data.next === "totp") {
          setStep("totp");
          setPassword("");
          return;
        }
      } catch {
        setError("تعذر الاتصال بالخادم");
      } finally {
        setBusy(false);
      }
    },
    [fingerprint, password, router, username],
  );

  const submitTotp = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError("");
      setBusy(true);
      try {
        const res = await fetch("/api/auth/verify-2fa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, fingerprint, trustDevice: true }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "الرمز غير صحيح");
          return;
        }
        /* استخدام انتقال متصفح كامل (location.replace) بدل router.push+refresh
           لضمان إرسال كوكي الجلسة الجديد فورًا وتجنب تعليق الكاش على صفحة الدخول */
        setSucceeded(true);
        window.setTimeout(() => {
          window.location.replace(next);
        }, 350);
      } catch {
        setError("تعذر الاتصال بالخادم");
      } finally {
        setBusy(false);
      }
    },
    [code, fingerprint, next],
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-linear-to-b from-steel-900 via-steel-800 to-steel-950 p-4">
      <div className="w-full max-w-sm">
        {/* الهوية — شعار اللوحة الموحّد فوق النموذج: طابع أمان واحترافية */}
        <div className="mb-8 text-center">
          <AdminBrandMark className="mx-auto mb-4 h-14 w-14 rounded-2xl shadow-lift" />
          <h1 className="text-xl font-bold text-white">لوحة التحكم السيادية</h1>
          <p className="mt-1 text-xs text-steel-300">كلام له لازمة — دخول محمي بطبقتين</p>
        </div>

        <div className="rounded-2xl border border-steel-700 bg-steel-800/80 p-6 shadow-lift backdrop-blur-sm">
          {step === "credentials" ? (
            <form onSubmit={submitCredentials} className="space-y-4">
              <div>
                <label htmlFor="username" className="mb-1.5 block text-xs font-bold text-steel-200">
                  اسم المستخدم
                </label>
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="field bg-steel-900/60 text-steel-50 placeholder:text-steel-400"
                  placeholder="اسم المالك"
                />
              </div>
              <div>
                <label htmlFor="password" className="mb-1.5 block text-xs font-bold text-steel-200">
                  كلمة المرور
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field bg-steel-900/60 text-steel-50 placeholder:text-steel-400"
                  placeholder="••••••••••••"
                />
              </div>

              {error && <p className="text-xs font-bold text-danger-400">{error}</p>}
              {lockInfo && (
                <p className="rounded-xl bg-danger-600/15 p-3 text-xs font-bold text-danger-400">
                  {lockInfo}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-copper-600 py-3 text-sm font-bold text-white shadow-soft transition-all hover:bg-copper-500 disabled:opacity-50"
              >
                {busy ? "جارٍ التحقق.." : "متابعة"}
              </button>
            </form>
          ) : (
            <form onSubmit={submitTotp} className="space-y-4">
              <div className="rounded-xl bg-steel-900/60 p-4 text-center">
                <p className="text-xs font-bold text-steel-200">
                  أدخل الرمز السري المتغير اللحظي
                </p>
                <p className="mt-1 text-[11px] leading-5 text-steel-300">
                  من تطبيق Google Authenticator أو 1Password — لا يمكن الدخول بدون هذا الرمز حتى لو كُشفت كلمة المرور.
                </p>
              </div>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className="field bg-steel-900/60 text-center text-2xl font-bold tracking-[0.5em] text-steel-50"
                placeholder="––––––"
                dir="ltr"
                autoFocus
              />

              {error && !succeeded && <p className="text-xs font-bold text-danger-400">{error}</p>}

              {succeeded ? (
                <div
                  className="rounded-xl border border-success-500/40 bg-success-500/10 p-3 text-center"
                  role="status"
                >
                  <p className="text-sm font-bold text-success-400">✓ تم التحقق بنجاح</p>
                  <p className="mt-1 text-[11px] leading-5 text-steel-200">
                    تم فتح جلستك بأمان — جارٍ نقلتك إلى اللوحة..
                  </p>
                  <a
                    href={next}
                    className="mt-2 inline-block text-[11px] font-bold text-copper-300 underline underline-offset-2 hover:text-copper-200"
                  >
                    فتح اللوحة مباشرة ←
                  </a>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={busy || code.length !== 6}
                  className="w-full rounded-xl bg-copper-600 py-3 text-sm font-bold text-white shadow-soft transition-all hover:bg-copper-500 disabled:opacity-50"
                >
                  {busy ? "جارٍ التحقق.." : "فتح اللوحة"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setStep("credentials")}
                className="w-full text-center text-xs text-steel-300 transition-colors hover:text-steel-100"
              >
                رجوع لتغيير بيانات الدخول
              </button>
            </form>
          )}
        </div>

        <p className="mt-6 text-center text-[10px] leading-5 text-steel-400">
          كل محاولة دخول تُسجَّل وتُرصد: IP، جهاز، وقت — والدخول من جهاز غير موثوق يطلق تنبيهًا أمنيًا فوريًا.
        </p>
      </div>
    </main>
  );
}
