import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

export type MemberEntity =
  "food_logs" | "water_logs" | "body_measurements" | "wellness_checkins" | "saved_meals";
export type MemberRecord = Record<string, Json | undefined> & {
  id: string;
  revision?: number;
  member_id?: string;
  log_date?: string;
  measured_on?: string;
  sleep_hours?: number | null;
  energy?: number | null;
  soreness?: number | null;
  notes?: string | null;
};
export type MemberMutation = {
  id: string;
  record_id: string;
  entity: MemberEntity;
  op: "put" | "delete";
  payload: MemberRecord;
  base_revision: number;
  group: string;
  status: "queued" | "sending" | "conflict" | "rejected";
  error?: string | undefined;
  server?: MemberRecord | null | undefined;
  server_revision?: number | undefined;
};
export type MemberState = {
  version: 1;
  cacheEpochs?: Partial<Record<MemberEntity, number>>;
  records: Partial<Record<MemberEntity, MemberRecord[]>>;
  queue: MemberMutation[];
  references: Partial<Record<string, Json>> & { schedule?: Json; targets?: Json };
  lastSync: string | null;
};
export const emptyMemberState = (): MemberState => ({
  version: 1,
  records: {},
  queue: [],
  references: {},
  lastSync: null,
});
