import { NativeSelect } from "@/components/ui/native-select";
import { useId, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { normalizeExercise } from "@/features/exercises/exercise-guidance";

type Person = { id: string; display_name: string | null; email: string | null };
export function AdminPersonPicker({
  people,
  value,
  onChange,
  label,
  disabled = false,
  emptyLabel,
  placeholder,
}: {
  people: Person[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  disabled?: boolean;
  emptyLabel?: string;
  placeholder?: string;
}) {
  const { locale, l } = useI18n();
  const [search, setSearch] = useState("");
  const id = useId();
  const matches = useMemo(
    () =>
      people.filter((p) =>
        normalizeExercise(`${p.display_name ?? ""} ${p.email ?? ""}`).includes(
          normalizeExercise(search),
        ),
      ),
    [people, search],
  );
  const selected = people.find((p) => p.id === value);
  const visible = matches.slice(0, 50);
  const options =
    selected && !visible.some((p) => p.id === value) ? [selected, ...visible] : visible;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input
        disabled={disabled}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label={`${l("Search", "بحث")} ${label}`}
        placeholder={placeholder ?? l("Search by name or email", "بحث بالاسم أو البريد الإلكتروني")}
      />
      <NativeSelect
        id={id}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{emptyLabel ?? l("Choose a member", "اختر عضواً")}</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.display_name || p.email || p.id}
          </option>
        ))}
      </NativeSelect>
      <p role="status" className="text-xs text-muted-foreground">
        {matches.length > 50
          ? l(
              "Showing the first 50 matches. Search to narrow your selection.",
              "تظهر أول 50 نتيجة. استخدم البحث لتضييق الاختيار.",
            )
          : locale === "ar"
            ? `${matches.length} نتيجة`
            : `${matches.length} matches`}
      </p>
    </div>
  );
}
