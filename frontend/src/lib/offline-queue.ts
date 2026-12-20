import type { IncidentCategory } from "./types";

export interface PendingOfflinePhoto {
  name: string;
  type: "image/jpeg" | "image/png" | "image/webp";
  size: number;
  blob: Blob;
}

export interface PendingOfflineReport {
  client_submission_id: string;
  qr_token: string;
  event_id: string;
  event_name: string;
  zone_id: string;
  zone_name: string;
  category: IncidentCategory;
  description: string;
  anonymous: boolean;
  consent_acknowledged: true;
  photos: PendingOfflinePhoto[];
  status: "PENDING" | "SYNCING" | "FAILED";
  error_message?: string;
  attempts: number;
  created_at: string;
}

const DB_NAME = "festivesafe_offline_db";
const DB_VERSION = 1;
const STORE_NAME = "pending_reports";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB is not available in this browser"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "client_submission_id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

export async function listOfflineReports(): Promise<PendingOfflineReport[]> {
  try {
    const db = await openDb();
    return await new Promise<PendingOfflineReport[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as PendingOfflineReport[]) ?? [];
        items.sort((a, b) => a.created_at.localeCompare(b.created_at));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function enqueueOfflineReport(
  report: PendingOfflineReport
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(report);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function updateOfflineReport(
  clientSubmissionId: string,
  patch: Partial<Pick<PendingOfflineReport, "status" | "error_message" | "attempts">>
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(clientSubmissionId);
    getReq.onsuccess = () => {
      const existing = getReq.result as PendingOfflineReport | undefined;
      if (!existing) {
        resolve();
        return;
      }
      const updated: PendingOfflineReport = {
        ...existing,
        ...patch,
      };
      const putReq = store.put(updated);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function removeOfflineReport(
  clientSubmissionId: string
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(clientSubmissionId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
