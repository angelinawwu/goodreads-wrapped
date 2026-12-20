'use client';

import type { Project } from './model';

/**
 * Books are kept in two places: IndexedDB (instant, every edit) and, in
 * development, designs/diorama/<id>.json in the repo (durable, committable).
 * On load the newer copy of each book wins.
 */

const DB = 'diorama-studio';
let dbp: Promise<IDBDatabase> | null = null;

function db() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('books')) d.createObjectStore('books', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const local = {
  list: () => tx<Project[]>('books', 'readonly', (s) => s.getAll() as IDBRequest<Project[]>).catch(() => [] as Project[]),
  put: (p: Project) => tx('books', 'readwrite', (s) => s.put(p)),
  remove: (id: string) => tx('books', 'readwrite', (s) => s.delete(id)),
  getMeta: <T>(k: string) => tx<T | undefined>('meta', 'readonly', (s) => s.get(k) as IDBRequest<T | undefined>).catch(() => undefined),
  setMeta: (k: string, v: unknown) => tx('meta', 'readwrite', (s) => s.put(v, k)),
};

export const disk = {
  writable: false,
  /** Each book's updatedAt as this tab last read or wrote it on disk */
  seen: new Map<string, number>(),
  async list(): Promise<Project[]> {
    try {
      const r = await fetch('/api/diorama', { cache: 'no-store' });
      disk.writable = r.headers.get('x-writable') === 'true';
      if (!r.ok) return [];
      const j = (await r.json()) as { books: Project[] };
      for (const b of j.books ?? []) if (b?.id) disk.seen.set(b.id, b.updatedAt ?? 0);
      return j.books ?? [];
    } catch {
      return [];
    }
  },
  /**
   * True once it's on disk, 'conflict' when the file changed since this tab last
   * saw it (saving would undo that change), or why it isn't saved
   */
  async put(p: Project, force = false): Promise<true | 'conflict' | string> {
    if (!disk.writable) return 'Saving to disk only works in dev';
    const base = force ? undefined : disk.seen.get(p.id);
    const url = base === undefined ? '/api/diorama' : `/api/diorama?base=${base}`;
    const r = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }).catch(() => null);
    if (!r) return 'The dev server didn’t answer';
    if (r.ok) {
      disk.seen.set(p.id, p.updatedAt);
      return true;
    }
    const body = await r.json().catch(() => null);
    if (body?.conflict) return 'conflict';
    return body?.error ?? `The server said ${r.status}`;
  },
  async remove(id: string) {
    if (!disk.writable) return;
    await fetch(`/api/diorama?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  /** Saves a dropped image into public/diorama/uploads so the book can point at it by URL. */
  async upload(file: File): Promise<string | null> {
    if (!disk.writable) return null;
    const body = new FormData();
    body.append('file', file);
    const r = await fetch('/api/diorama/upload', { method: 'POST', body }).catch(() => null);
    if (!r?.ok) return null;
    return ((await r.json()) as { src: string }).src;
  },
};

/** Every book from both stores, newest copy of each. */
export async function loadBooks(): Promise<Project[]> {
  const [a, b] = await Promise.all([local.list(), disk.list()]);
  const byId = new Map<string, Project>();
  for (const p of [...a, ...b]) {
    if (!p || p.version !== 1) continue;
    const have = byId.get(p.id);
    if (!have || (p.updatedAt ?? 0) > (have.updatedAt ?? 0)) byId.set(p.id, p);
  }
  return [...byId.values()].sort((x, y) => y.updatedAt - x.updatedAt);
}
