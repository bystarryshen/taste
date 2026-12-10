import { normalisePalette, type PaletteEntry } from './palette';

// Taste studies the user makes. They are the user's own work and live on this device (IndexedDB).
// No Pinterest data is kept here: once published we only remember *when*, not any Pinterest IDs.

export interface Study {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** The cropped image (STUDY_IMAGE size), JPEG. */
  image: Blob;
  palette: PaletteEntry[];
  notes: string[];
  publishedAt: number | null;
  /** True when the last publish was simulated in demo mode (it doesn't count outside demo mode). */
  publishedDemo?: boolean;
  /** The study's number on this device, from 1 (printed on the card as "No. n"). */
  number?: number;
  /** 'own' = the user's photo or design (they ticked the rights box); 'sample' = a demo sample photo, never publishable for real. */
  origin?: 'own' | 'sample';
}

const DB = 'taste';
const STORE = 'studies';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

export async function listStudies(): Promise<Study[]> {
  try {
    const all = await tx<Study[]>('readonly', (s) => s.getAll() as IDBRequest<Study[]>);
    return all.map(normalise).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function getStudy(id: string): Promise<Study | undefined> {
  const s = await tx<Study | undefined>('readonly', (st) => st.get(id) as IDBRequest<Study | undefined>);
  return s ? normalise(s) : undefined;
}

/** Drafts saved before palettes carried shares and sample points. */
function normalise(s: Study): Study {
  return { ...s, palette: normalisePalette(s.palette as (PaletteEntry | string)[]) };
}

export async function saveStudy(study: Study): Promise<void> {
  await tx('readwrite', (s) => s.put(study));
}

export async function deleteStudy(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

export async function nextStudyNumber(): Promise<number> {
  const all = await listStudies();
  return all.reduce((m, s) => Math.max(m, s.number ?? 0), 0) + 1;
}

export function newStudyId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
