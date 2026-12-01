import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { useI18n, type Locale } from "@/lib/i18n";
import type { profileSettingsStatus } from "@/features/offline/offline-profile-settings";

/** Preference fields; the route owns the drafts, the unsaved-changes guard and saving. */
export function ProfilePreferencesForm({
  className,
  busy,
  fields,
  dirty,
  saveMessage,
  saveError,
  settingsStatus,
  settingsBlocked,
  onSave,
  onDiscardPending,
}: {
  className: string;
  busy: boolean;
  fields: {
    name: string;
    setName: (value: string) => void;
    locale: Locale;
    setLocale: (value: Locale) => void;
    units: string;
    setUnits: (value: string) => void;
    rest: number;
    setRest: (value: number) => void;
    optIn: boolean;
    setOptIn: (value: boolean) => void;
  };
  dirty: boolean;
  saveMessage: string;
  saveError: boolean;
  settingsStatus: ReturnType<typeof profileSettingsStatus>;
  settingsBlocked: boolean;
  onSave: () => void;
  onDiscardPending: () => void;
}) {
  const { t, l } = useI18n();
  const { name, setName, locale, setLocale, units, setUnits, rest, setRest, optIn, setOptIn } =
    fields;
  return (
    <div className={`${className} space-y-4`}>
      <h2 className="font-heading font-semibold">{l("Preferences", "التفضيلات")}</h2>
      <div className="space-y-2">
        <Label htmlFor="profile-display-name">{t("displayName")}</Label>
        <Input
          id="profile-display-name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="profile-language">{t("language")}</Label>
          <NativeSelect
            id="profile-language"
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
          >
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor="profile-units">{t("units")}</Label>
          <NativeSelect id="profile-units" value={units} onChange={(e) => setUnits(e.target.value)}>
            <option value="metric">{t("metric")}</option>
            <option value="imperial">{t("imperial")}</option>
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor="profile-rest">{l("Default rest timer", "مدة الراحة الافتراضية")}</Label>
          <NativeSelect
            id="profile-rest"
            value={rest}
            onChange={(e) => setRest(Number(e.target.value))}
          >
            {[30, 60, 90, 120, 180, 240].map((s) => (
              <option key={s} value={s}>
                {s >= 60 ? `${s / 60} ${t("min")}` : `${s}s`}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <label className="flex items-center justify-between gap-4 rounded-lg bg-muted/40 p-3 text-sm">
        <span>
          {t("showMe")}
          <span className="block text-xs text-muted-foreground">{t("lbHint")}</span>
        </span>
        <Switch checked={optIn} onCheckedChange={setOptIn} />
      </label>
      {dirty && (
        <p role="status" className="text-sm text-gold">
          {l("Unsaved preferences", "تغييرات غير محفوظة")}
        </p>
      )}
      {saveMessage && (
        <p role={saveError ? "alert" : "status"} className="text-sm">
          {saveMessage}
        </p>
      )}
      {settingsStatus === "pending" && (
        <p role="status" className="text-sm text-muted-foreground">
          {l(
            "Saved on this device. Waiting to sync.",
            "تم الحفظ على هذا الجهاز. بانتظار المزامنة.",
          )}
        </p>
      )}
      {settingsBlocked && (
        <div className="space-y-2">
          <p role="alert" className="text-sm">
            {settingsStatus === "conflict"
              ? l(
                  "Some preferences changed on another device. Discard pending edits to edit them again.",
                  "تغيرت بعض التفضيلات على جهاز آخر. احذف التغييرات المعلقة لإعادة تعديلها.",
                )
              : l(
                  "Preferences could not sync. Discard pending edits to edit them again.",
                  "تعذرت مزامنة التفضيلات. احذف التغييرات المعلقة لإعادة تعديلها.",
                )}
          </p>
          <Button variant="secondary" onClick={onDiscardPending} disabled={busy}>
            {l("Discard pending edits", "حذف التغييرات المعلقة")}
          </Button>
        </div>
      )}
      <Button onClick={onSave} disabled={busy || !dirty || settingsBlocked}>
        {t("save")}
      </Button>
    </div>
  );
}
