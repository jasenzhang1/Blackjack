/**
 * Uploaded hand histories, kept in this browser's IndexedDB (hand files are too large for
 * localStorage). Nothing here is sent to the account.
 */
import type { Hand } from './history';

export interface Upload {
  id: string;
  /** File name, or "Pasted hands". */
  name: string;
  added: number;
  hands: Hand[];
  /** Hands in the file that could not be read (not Hold'em, or an unknown format). */
  skipped: number;
}

const DB = 'bjlab-hands';
const STORE = 'uploads';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function listUploads(): Promise<Upload[]> {
  const all = await run('readonly', (s) => s.getAll() as IDBRequest<Upload[]>);
  return all.sort((a, b) => b.added - a.added);
}

export const saveUpload = (u: Upload): Promise<IDBValidKey> => run('readwrite', (s) => s.put(u));
export const deleteUpload = (id: string): Promise<undefined> => run('readwrite', (s) => s.delete(id));
