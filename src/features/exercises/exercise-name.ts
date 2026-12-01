// The imported catalogue stores names in lowercase ("barbell bench press"). Title-case those
// for display; names with any capital letter (coach-written, Arabic) stay exactly as typed.
export function displayName(name: string): string;
export function displayName(name: string | null | undefined): string | undefined;
export function displayName(name: string | null | undefined) {
  if (!name || name !== name.toLowerCase()) return name ?? undefined;
  return name.replace(/(^|[\s(/-])([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase());
}
