import {
  emptyMemberState,
  type MemberEntity,
  type MemberRecord,
  type MemberState,
} from "@/features/offline/member-store-types";

let connection: Promise<IDBDatabase> | undefined;
export const STORES = ["members", "member_records", "member_references"];
export type StoredRow = { entity: MemberEntity; position: number; row: MemberRecord };
export const scopeRange = (scope: string) => IDBKeyRange.bound([scope], [scope, []]);
// The per-member value; empty lists are named so callers still see `[]` rather than undefined.
export function metaOf({ records, references: _references, ...meta }: MemberState) {
  const emptyEntities = (Object.keys(records) as MemberEntity[]).filter(
    (entity) => !records[entity]?.length,
  );
  return emptyEntities.length ? { ...meta, emptyEntities } : meta;
}
function upgradeMemberData(r: IDBOpenDBRequest, oldVersion: number) {
  const db = r.result;
  if (oldVersion < 1) db.createObjectStore("members");
  if (oldVersion >= 2) return;
  const rowStore = db.createObjectStore("member_records"),
    refStore = db.createObjectStore("member_references");
  if (oldVersion < 1) return;
  const cursor = r.transaction!.objectStore("members").openCursor();
  cursor.onsuccess = () => {
    const c = cursor.result;
    if (!c) return;
    const scope = c.key as string,
      state = c.value as MemberState;
    for (const [entity, rows] of Object.entries(state.records ?? {}))
      (rows ?? []).forEach((row, position) =>
        rowStore.put({ entity, position, row }, [scope, entity, row.id]),
      );
    for (const [name, value] of Object.entries(state.references ?? {}))
      if (value !== undefined) refStore.put(value, [scope, name]);
    c.update(metaOf({ ...state, records: state.records ?? {} }));
    c.continue();
  };
}
export type LoadedState = { state: MemberState; positions: Map<string, number>; meta: unknown };
export const rowKey = (entity: string, id: string) => `${entity}\u0000${id}`;
// Callback-based so the transaction stays active for the write that follows.
export function loadState(
  tx: IDBTransaction,
  scope: string,
  onLoaded: (loaded: LoadedState) => void,
) {
  const range = scopeRange(scope),
    refStore = tx.objectStore("member_references"),
    meta = tx.objectStore("members").get(scope),
    rows = tx.objectStore("member_records").getAll(range),
    refKeys = refStore.getAllKeys(range),
    refValues = refStore.getAll(range);
  let pending = 4;
  const done = () => {
    if (--pending) return;
    const base = meta.result ?? emptyMemberState();
    const state: MemberState = { ...base, records: {}, references: {} };
    const positions = new Map<string, number>();
    const stored = (rows.result as StoredRow[]).sort((a, b) => a.position - b.position);
    for (const { entity, position, row } of stored) {
      (state.records[entity] ??= []).push(row);
      positions.set(rowKey(entity, row.id), position);
    }
    for (const entity of (base.emptyEntities ?? []) as MemberEntity[]) state.records[entity] ??= [];
    delete (state as { emptyEntities?: unknown }).emptyEntities;
    refKeys.result.forEach((key, i) => {
      state.references[(key as string[])[1]!] = refValues.result[i];
    });
    onLoaded({ state, positions, meta: meta.result });
  };
  for (const request of [meta, rows, refKeys, refValues]) request.onsuccess = done;
}
export function writeChanges(
  tx: IDBTransaction,
  scope: string,
  before: LoadedState,
  after: MemberState,
) {
  const rowStore = tx.objectStore("member_records"),
    refStore = tx.objectStore("member_references");
  const entities = new Set([
    ...Object.keys(before.state.records),
    ...Object.keys(after.records),
  ] as MemberEntity[]);
  for (const entity of entities) {
    const old = new Map(
      (before.state.records[entity] ?? []).map((row) => [
        row.id,
        { position: before.positions.get(rowKey(entity, row.id))!, json: JSON.stringify(row) },
      ]),
    );
    const lowest = Math.min(0, ...[...old.values()].map((o) => o.position));
    const kept = new Set<string>();
    let last = -Infinity;
    for (const row of after.records[entity] ?? []) {
      kept.add(row.id);
      const prior = old.get(row.id);
      // Keep stored positions while list order holds; renumber only rows that moved.
      const position =
        prior && prior.position > last
          ? prior.position
          : last === -Infinity
            ? lowest - 1
            : last + 1;
      if (!prior || prior.position !== position || prior.json !== JSON.stringify(row))
        rowStore.put({ entity, position, row }, [scope, entity, row.id]);
      last = position;
    }
    for (const id of old.keys()) if (!kept.has(id)) rowStore.delete([scope, entity, id]);
  }
  for (const name of new Set([
    ...Object.keys(before.state.references),
    ...Object.keys(after.references),
  ])) {
    const value = after.references[name];
    if (value === undefined) {
      if (before.state.references[name] !== undefined) refStore.delete([scope, name]);
    } else if (JSON.stringify(value) !== JSON.stringify(before.state.references[name]))
      refStore.put(value, [scope, name]);
  }
  const meta = metaOf(after);
  if (JSON.stringify(meta) !== JSON.stringify(before.meta))
    tx.objectStore("members").put(meta, scope);
}
export function database() {
  if (!connection)
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("prime-fitness-member-data", 2);
      r.onupgradeneeded = (event) => upgradeMemberData(r, event.oldVersion);
      r.onsuccess = () => {
        // Let a newer build in another tab upgrade the schema; the next call reopens.
        r.result.onversionchange = () => {
          r.result.close();
          connection = undefined;
        };
        resolve(r.result);
      };
      r.onerror = () => reject(r.error);
      r.onblocked = () =>
        reject(new Error("Close other Prime Fitness tabs to update member storage."));
    }).catch((e) => {
      connection = undefined;
      throw e;
    });
  return connection;
}
