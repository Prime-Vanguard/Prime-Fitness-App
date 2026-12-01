import { useI18n } from "@/lib/i18n";
export function OverlayCloseLabel() {
  const { locale, l } = useI18n();
  return <span className="sr-only">{l("Close", "إغلاق")}</span>;
}
