import { supabase } from "@/integrations/supabase/client";
import { parseVersionItems, type VersionItem } from "@/features/coach/program-versions";
import { preparePolicy, type PolicyDraft, type PolicyRow } from "@/features/coach/coach-policy";
import { type Schedule } from "@/features/coach/coach-training-write";
import { fetchAll } from "@/lib/pagination";

export async function loadControls(member: string) {
  const assignment = await supabase
    .from("program_assignments")
    .select("id,program_version_id")
    .eq("member_id", member)
    .eq("active", true)
    .maybeSingle();
  if (assignment.error) throw assignment.error;
  if (!assignment.data) return null;
  const [version, policies, schedule, person] = await Promise.all([
    supabase
      .from("program_versions")
      .select("*")
      .eq("id", assignment.data.program_version_id)
      .single(),
    fetchAll(
      (from, to) =>
        supabase
          .from("training_policies")
          .select("*")
          .eq("member_id", member)
          .eq("program_version_id", assignment.data!.program_version_id)
          .order("id")
          .range(from, to),
      (row) => row.id,
    ),
    supabase
      .from("program_schedules")
      .select("mode,start_date")
      .eq("assignment_id", assignment.data.id)
      .eq("member_id", member)
      .maybeSingle(),
    supabase.from("profiles").select("display_name,email").eq("id", member).maybeSingle(),
  ]);
  if (version.error) throw version.error;
  if (schedule.error) throw schedule.error;
  if (person.error) throw person.error;
  return {
    assignment: assignment.data,
    version: version.data,
    items: parseVersionItems(version.data.items),
    policies,
    schedule: schedule.data,
    memberName: person.data?.display_name || person.data?.email || "",
  };
}
export type Controls = NonNullable<Awaited<ReturnType<typeof loadControls>>>;
export type Draft = { form: PolicyDraft; original?: PolicyRow | undefined };
export type Review =
  | { kind: "policy"; item: VersionItem; draft: Draft; payload: ReturnType<typeof preparePolicy> }
  | { kind: "schedule"; target: Schedule };
