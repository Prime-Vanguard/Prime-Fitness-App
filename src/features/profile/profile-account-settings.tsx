import { ChevronDown, ChevronRight, Cloud, Settings2 } from "lucide-react";
import { PasswordField } from "@/components/auth-fields";
import { Button } from "@/components/ui/button";
import type { useMe } from "@/hooks/use-me";
import { useI18n } from "@/lib/i18n";

type Profile = NonNullable<ReturnType<typeof useMe>["data"]>["profile"];

/** Account section below the member card: credentials, password and shortcut rows. */
export function ProfileAccountSettings({
  className: card,
  busy,
  email,
  profile: p,
  rest,
  password,
  onChangePassword,
  onOpenSection,
}: {
  className: string;
  busy: boolean;
  email: string | undefined;
  profile: Profile | undefined;
  rest: number;
  password: {
    value: string;
    setValue: (value: string) => void;
    confirm: string;
    setConfirm: (value: string) => void;
    message: string;
    error: boolean;
  };
  onChangePassword: () => void;
  onOpenSection: (section: "preferences" | "offline") => void;
}) {
  const { t, l } = useI18n();
  return (
    <>
      {/* Show actual account details; the mockup's passkey and ecosystem claims
          are not supported authentication methods or verified integrations. */}
      <section
        className={`${card} space-y-4`}
        aria-label={l("Account credentials", "بيانات الحساب")}
      >
        <h2 className="font-heading text-base font-bold">
          {l("Security & credentials", "الأمان وبيانات الحساب")}
        </h2>
        <div className="space-y-3 rounded-lg bg-background p-4 text-sm">
          <p className="text-xs text-muted-foreground">{l("Member email", "بريد العضو")}</p>
          <p className="break-words" dir="ltr">
            {p?.email || email}
          </p>
          <p className="text-xs text-muted-foreground">
            {l("Email and password sign-in", "تسجيل الدخول بالبريد وكلمة المرور")}
          </p>
        </div>
      </section>
      {/* Disclosure never clears values: unsaved-password navigation guards still apply. */}
      <details className={`${card} group`} data-profile-password>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-heading font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold [&::-webkit-details-marker]:hidden">
          {l("Change password", "تغيير كلمة المرور")}
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-4 pt-4">
          <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
            <PasswordField
              id="profile-new-password"
              fresh
              label={l("New password", "كلمة المرور الجديدة")}
              value={password.value}
              onChange={password.setValue}
              invalid={password.error}
              errorId="profile-password-feedback"
            />
            <PasswordField
              id="profile-confirm-password"
              fresh
              label={l("Confirm password", "تأكيد كلمة المرور")}
              value={password.confirm}
              onChange={password.setConfirm}
              invalid={password.error}
              errorId="profile-password-feedback"
            />
          </fieldset>
          {password.message && (
            <p
              id="profile-password-feedback"
              role={password.error ? "alert" : "status"}
              className="text-sm"
            >
              {password.message}
            </p>
          )}
          <Button variant="secondary" onClick={onChangePassword} disabled={busy || !password.value}>
            {l("Update password", "تحديث كلمة المرور")}
          </Button>
        </div>
      </details>
      {/* Overview rows link to existing URL sections; previews use saved profile
          values and never imply that a local queue is synchronized. */}
      <section
        aria-label={l("Preferences overview", "نظرة عامة على التفضيلات")}
        className="space-y-2"
      >
        <h2 className="px-1 font-heading text-base font-bold">
          {l("Preferences overview", "نظرة عامة على التفضيلات")}
        </h2>
        <button
          type="button"
          disabled={busy}
          onClick={() => onOpenSection("preferences")}
          className={`${card} flex w-full items-center gap-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold`}
        >
          <Settings2 aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">
              {l("Language, units & rest", "اللغة والوحدات والراحة")}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {p
                ? `${p.locale === "ar" ? "العربية" : "English"} · ${p.units === "imperial" ? t("imperial") : t("metric")} · ${rest}s`
                : "—"}
            </span>
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0 rtl:rotate-180" />
        </button>
      </section>
      <section aria-label={l("Storage & sync", "التخزين والمزامنة")} className="space-y-2">
        <h2 className="px-1 font-heading text-base font-bold">
          {l("Storage & sync", "التخزين والمزامنة")}
        </h2>
        <button
          type="button"
          disabled={busy}
          onClick={() => onOpenSection("offline")}
          aria-label={l("Review app & offline", "مراجعة التطبيق ودون اتصال")}
          className={`${card} flex w-full items-center gap-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold`}
        >
          <Cloud aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">
              {l("App & offline", "التطبيق ودون اتصال")}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {l(
                "Review synchronization and device storage",
                "مراجعة المزامنة والتخزين على الجهاز",
              )}
            </span>
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0 rtl:rotate-180" />
        </button>
      </section>
    </>
  );
}
