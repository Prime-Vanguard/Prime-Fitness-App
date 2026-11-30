/** Status pill colours shared by PV claims and reward requests. */
export const statusCls: Record<string, string> = {
  pending: "bg-muted text-muted-foreground",
  approved: "bg-success/15 text-success",
  rejected: "bg-destructive/15 text-destructive",
  needs_info: "bg-gold/15 text-gold",
};

export type RewardFilters = { search: string; affordable: boolean; available: boolean };
export const noRewardFilters: RewardFilters = { search: "", affordable: false, available: false };
