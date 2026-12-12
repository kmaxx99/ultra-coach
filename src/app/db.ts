// Speicher auf dem iPhone (IndexedDB). Nichts verlässt das Gerät, außer du exportierst es selbst.
export const STORES = ["checkin", "tageswerte", "aktivitaet", "plan", "empfehlung", "einstellung"] as const;
export type StoreName = (typeof STORES)[number];
const KEYS: Record<StoreName, string> = { checkin: "datum", tageswerte: "datum", aktivitaet: "id", plan: "id", empfehlung: "datum", einstellung: "key" };
const DB_NAME = "ultra-coach";

let dbPromise: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: KEYS[s] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
  }));
}

export const alle = <T>(s: StoreName) => tx<T[]>(s, "readonly", (o) => o.getAll() as IDBRequest<T[]>).then((r) => r ?? []);
export const hole = <T>(s: StoreName, key: string) => tx<T>(s, "readonly", (o) => o.get(key) as IDBRequest<T>);
export const speichere = (s: StoreName, wert: object) => tx(s, "readwrite", (o) => { o.put(wert); }).then(() => undefined);
export const entferne = (s: StoreName, key: string) => tx(s, "readwrite", (o) => { o.delete(key); }).then(() => undefined);
export const leere = (s: StoreName) => tx(s, "readwrite", (o) => { o.clear(); }).then(() => undefined);

export async function exportiere(): Promise<Record<string, unknown>> {
  const daten: Record<string, unknown> = { app: "ultra-coach", version: 1, exportiertAm: new Date().toISOString() };
  for (const s of STORES) daten[s] = await alle(s);
  return daten;
}

export async function importiere(daten: Record<string, unknown>): Promise<void> {
  if (daten.app !== "ultra-coach") throw new Error("Das ist keine Ultra-Coach-Exportdatei.");
  for (const s of STORES) {
    const liste = daten[s];
    if (!Array.isArray(liste)) continue;
    await leere(s);
    for (const w of liste) await speichere(s, w);
  }
}

export function loescheAlles(): Promise<void> {
  return new Promise((resolve, reject) => {
    const go = () => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    };
    if (dbPromise) dbPromise.then((db) => { db.close(); dbPromise = null; go(); }, go); else go();
  });
}
