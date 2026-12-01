import { qk } from "@/lib/query-keys";
import { NativeSelect } from "@/components/ui/native-select";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";
import { normalizeExercise } from "@/features/exercises/exercise-guidance";
import {
  createPvTask,
  setPvTaskActive,
  taskInput,
  updatePvTask,
  type PvTask,
  type TaskValues,
} from "@/features/admin/admin-pv";
import { AdminEditorDrawer } from "@/features/admin/admin-editor-drawer";
import { AdminChangeReview, type AdminReview } from "@/features/admin/admin-change-review";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type TaskRequest = TaskValues & { id: string };
const taskDraft = (task: PvTask) => ({
  id: task.id,
  title_en: task.title_en,
  title_ar: task.title_ar ?? "",
  description: task.description ?? "",
  points: String(task.points),
});
const blankDraft = (): ReturnType<typeof taskDraft> => ({
  id: crypto.randomUUID(),
  title_en: "",
  title_ar: "",
  description: "",
  points: "",
});
export function PvTaskManager({
  actor,
  enabled,
  visible,
  tasks,
  onDirty,
}: {
  actor: string;
  enabled: boolean;
  visible: boolean;
  tasks: UseQueryResult<PvTask[], Error>;
  onDirty: (id: string, dirty: boolean) => void;
}) {
  const { t, locale } = useI18n(),
    qc = useQueryClient();
  const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
  const [open, setOpen] = useState(false),
    [review, setReview] = useState<AdminReview | null>(null);
  const [draft, setDraft] = useState(blankDraft),
    [editing, setEditing] = useState<PvTask | null>(null);
  const [pending, setPending] = useState<TaskRequest | null>(null),
    [error, setError] = useState("");
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [page, setPage] = useState(1),
    [saved, setSaved] = useState(false);
  const ready = enabled && !tasks.error && !!tasks.data;
  useEffect(() => {
    const changed = editing
      ? JSON.stringify(draft) !== JSON.stringify(taskDraft(editing))
      : !!draft.title_en || !!draft.title_ar || !!draft.description || !!draft.points;
    onDirty("task", changed || !!pending || !!review);
  }, [draft, editing, pending, review, onDirty]);
  function closeEditor() {
    setOpen(false);
    // An edit draft belongs to that task; the next Create starts blank.
    if (editing) {
      setEditing(null);
      setDraft(blankDraft());
    }
  }
  function startEdit(task: PvTask) {
    setError("");
    setSaved(false);
    setEditing(task);
    setDraft(taskDraft(task));
    setOpen(true);
  }
  const rows = (tasks.data ?? []).filter(
    (task) =>
      normalizeExercise(`${task.title_en} ${task.title_ar ?? ""}`).includes(
        normalizeExercise(search),
      ) &&
      (filter === "all" || task.active === (filter === "active")),
  );
  const pages = Math.max(1, Math.ceil(rows.length / 25)),
    shown = Math.min(page, pages);
  function accepted(task: PvTask) {
    // Edits keep their place in the list; new tasks go first, as the server orders them.
    qc.setQueryData<PvTask[]>(qk.adminPvTasks(actor), (old = []) =>
      old.some((r) => r.id === task.id)
        ? old.map((r) => (r.id === task.id ? task : r))
        : [task, ...old],
    );
    void qc.invalidateQueries({ queryKey: qk.adminPvTasks(actor) });
    void qc.invalidateQueries({ queryKey: qk.gamification() });
    setSaved(true);
  }
  // A refused save means the list is stale; refetch so the next attempt starts from the current row.
  async function refreshOnFailure<T>(save: Promise<T>) {
    try {
      return await save;
    } catch (failure) {
      void qc.invalidateQueries({ queryKey: qk.adminPvTasks(actor) });
      throw failure;
    }
  }
  function prepare(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!ready) return;
    try {
      if (editing) {
        const values = taskInput(draft),
          task = editing;
        setReview({
          title: l("Review PV task changes", "مراجعة تعديلات مهمة PV"),
          description: locale === "ar" ? values.title_ar || values.title_en : values.title_en,
          details: (
            <div className="space-y-2 text-sm">
              {task.points !== values.points && (
                <p>
                  <bdi>
                    {task.points} → {values.points} PV
                  </bdi>
                </p>
              )}
              <p>
                {l(
                  "Approved claims keep the points they were awarded. Pending claims get the new points when approved.",
                  "الطلبات اللي اتوافق عليها بتفضل بنقاطها. الطلبات اللي لسه مستنية بتاخد النقاط الجديدة لما تتوافق.",
                )}
              </p>
            </div>
          ),
          save: async () => {
            accepted(await refreshOnFailure(updatePvTask(actor, task, values)));
            setEditing(null);
            setDraft(blankDraft());
            setOpen(false);
          },
        });
        return;
      }
      const input = pending ?? { id: draft.id, ...taskInput(draft) };
      setReview({
        title: l("Review new PV task", "مراجعة مهمة PV جديدة"),
        description: locale === "ar" ? input.title_ar || input.title_en : input.title_en,
        details: (
          <p className="text-sm">
            <bdi>{input.points} PV</bdi> ·{" "}
            {l(
              "Awarded by the server only after an eligible claim is approved.",
              "يمنحها الخادم فقط بعد الموافقة على طلب مستوفٍ للشروط.",
            )}
          </p>
        ),
        save: async () => {
          const row = await createPvTask(actor, input, () => setPending(input));
          accepted(row);
          setDraft(blankDraft());
          setPending(null);
          setOpen(false);
        },
      });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  function toggle(task: PvTask) {
    setReview({
      title: l("Review task visibility", "مراجعة ظهور المهمة"),
      description: locale === "ar" ? task.title_ar || task.title_en : task.title_en,
      details: (
        <p className="text-sm">
          {task.active
            ? l(
                "Hide this task from new submissions. Existing claims remain available for review.",
                "إخفاء هذه المهمة عن الطلبات الجديدة. تبقى الطلبات الحالية متاحة للمراجعة.",
              )
            : l(
                "Make this task available for new submissions.",
                "إتاحة هذه المهمة للطلبات الجديدة.",
              )}
        </p>
      ),
      save: async () =>
        accepted(await refreshOnFailure(setPvTaskActive(actor, task, !task.active))),
    });
  }
  return (
    <section aria-label={l("PV tasks", "مهام PV")} className="mt-6 space-y-5">
      <p className="text-sm text-muted-foreground">
        {l(
          "Manage the tasks members can claim. Claim decisions are handled in the separate review queue.",
          "أدر المهام التي يمكن للأعضاء تقديم طلبات لها. تُراجع الطلبات في قائمة المراجعة المنفصلة.",
        )}
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <label className="w-full max-w-sm text-sm">
          {l("Search tasks", "بحث المهام")}
          <Input
            className="mt-1"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="text-sm min-w-0 max-w-full block">
          {l("Task visibility", "ظهور المهام")}
          <NativeSelect
            className="mt-2"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">{l("All", "الكل")}</option>
            <option value="active">{t("active")}</option>
            <option value="hidden">{t("hidden")}</option>
          </NativeSelect>
        </label>
        <Button disabled={!ready || !!editing} onClick={() => setOpen(true)}>
          {l("Create PV task", "إنشاء مهمة PV")}
        </Button>
      </div>
      {visible && tasks.isPending && (
        <p role="status">{l("Loading tasks…", "جارٍ تحميل المهام…")}</p>
      )}
      {tasks.error && (
        <div role="alert" className="text-sm text-destructive">
          {l(
            "Tasks could not be loaded completely. Your draft is retained.",
            "تعذر تحميل المهام بالكامل. تم الاحتفاظ بمسودتك.",
          )}
          <Button variant="outline" onClick={() => void tasks.refetch()}>
            {l("Retry tasks", "إعادة تحميل المهام")}
          </Button>
        </div>
      )}
      {saved && (
        <p role="status" className="text-sm text-success">
          {l("Task changes saved.", "تم حفظ تغييرات المهمة.")}
        </p>
      )}
      {!tasks.isPending && !tasks.error && !rows.length && (
        <p role="status" className="text-sm">
          {l("No tasks match this view.", "لا توجد مهام تطابق هذا العرض.")}
        </p>
      )}
      <ul className="space-y-3">
        {rows.slice((shown - 1) * 25, shown * 25).map((task) => (
          <li
            key={task.id}
            className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-5"
          >
            <p className="break-words font-medium">
              {locale === "ar" ? task.title_ar || task.title_en : task.title_en}
            </p>
            {task.description && (
              <p dir="auto" className="break-words text-sm text-muted-foreground">
                {task.description}
              </p>
            )}
            <p className="text-sm">
              <bdi>{task.points} PV</bdi> · {task.active ? t("active") : t("hidden")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!ready || !!review || !!pending}
                onClick={() => startEdit(task)}
              >
                {l("Edit task", "تعديل المهمة")}
              </Button>
              <Button variant="outline" disabled={!ready || !!review} onClick={() => toggle(task)}>
                {task.active ? l("Hide task", "إخفاء المهمة") : l("Activate task", "تفعيل المهمة")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav
          aria-label={l("Task pages", "صفحات المهام")}
          className="flex items-center justify-between gap-3"
        >
          <Button variant="outline" disabled={shown === 1} onClick={() => setPage(shown - 1)}>
            {l("Previous tasks", "المهام السابقة")}
          </Button>
          <span>
            <bdi>
              {shown} / {pages}
            </bdi>
          </span>
          <Button variant="outline" disabled={shown === pages} onClick={() => setPage(shown + 1)}>
            {l("Next tasks", "المهام التالية")}
          </Button>
        </nav>
      )}
      <AdminEditorDrawer
        open={visible && open}
        close={closeEditor}
        locked={!!review}
        title={editing ? l("Edit PV task", "تعديل مهمة PV") : l("Create PV task", "إنشاء مهمة PV")}
        description={l(
          "Set bilingual task titles and a whole-number PV award.",
          "حدد عنوانَي المهمة وقيمة مكافأة PV كعدد صحيح.",
        )}
      >
        <form onSubmit={prepare} className="space-y-5">
          <label className="block text-sm">
            {l("Title (English)", "العنوان بالإنجليزية")}
            <Input
              className="mt-1"
              dir="ltr"
              required
              maxLength={200}
              disabled={!!pending || !!review}
              value={draft.title_en}
              onChange={(e) => setDraft({ ...draft, title_en: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            {l("Title (Arabic)", "العنوان بالعربية")}
            <Input
              className="mt-1"
              dir="rtl"
              maxLength={200}
              disabled={!!pending || !!review}
              value={draft.title_ar}
              onChange={(e) => setDraft({ ...draft, title_ar: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            {l("Description (optional)", "الوصف (اختياري)")}
            <Textarea
              className="mt-1"
              dir="auto"
              maxLength={1000}
              disabled={!!pending || !!review}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            {l("PV points", "نقاط PV")}
            <Input
              className="mt-1"
              inputMode="numeric"
              required
              disabled={!!pending || !!review}
              value={draft.points}
              onChange={(e) => setDraft({ ...draft, points: e.target.value })}
            />
          </label>
          {pending && (
            <p role="status" className="text-sm">
              {l(
                "This task request may already be saved. Retry the same request before creating another.",
                "قد يكون طلب المهمة محفوظاً بالفعل. أعد محاولة الطلب نفسه قبل إنشاء مهمة أخرى.",
              )}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={!ready || !!review}>
            {editing
              ? l("Review task changes", "مراجعة تعديلات المهمة")
              : l("Review new PV task", "مراجعة مهمة PV جديدة")}
          </Button>
        </form>
      </AdminEditorDrawer>
      <AdminChangeReview review={review} close={() => setReview(null)} />
    </section>
  );
}
