// IndexedDB storage. Everything stays in this browser on this computer.
import { STORES } from './logic.js';

const DB_NAME = 'secretary';
const DB_VERSION = 1;
let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return dbPromise;
}

function tx(stores, mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    result = fn(t);
  }));
}

function reqValue(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function all(store) {
  const db = await openDB();
  return reqValue(db.transaction(store).objectStore(store).getAll());
}

export async function get(store, id) {
  const db = await openDB();
  return reqValue(db.transaction(store).objectStore(store).get(id));
}

export function put(store, obj) {
  return tx([store], 'readwrite', t => { t.objectStore(store).put(obj); return obj; });
}

export function remove(store, id) {
  return tx([store], 'readwrite', t => { t.objectStore(store).delete(id); });
}

export async function getSetting(key, fallback) {
  const row = await get('settings', key);
  return row === undefined ? fallback : row.value;
}

export function setSetting(key, value) {
  return put('settings', { id: key, value });
}

export async function loadAll() {
  const out = {};
  for (const s of STORES) out[s] = await all(s);
  return out;
}

// Settings that belong to this phone only: the key to the office computer never goes into a
// backup file, and restoring a backup keeps this phone's connection.
export const LOCAL_ONLY_SETTINGS = ['bridgeUrl', 'bridgeToken', 'bridgeDeviceId', 'bridgeName', 'bridgeLastBackup', 'lastCallDate', 'azureKey',
  // The PIN lock belongs to this device: a backup can neither carry it away nor replace it.
  'lockPinHash', 'lockSalt', 'lockAlgo', 'lockFails', 'lockUntil'];

export async function exportAll() {
  const data = await loadAll();
  data.settings = data.settings.filter(r => !LOCAL_ONLY_SETTINGS.includes(r.id));
  return { app: 'secretary', version: 1, exportedAt: new Date().toISOString(), data };
}

// Replaces everything in one transaction, so a failure leaves old data intact.
export async function importAll(backup) {
  const keep = (await all('settings')).filter(r => LOCAL_ONLY_SETTINGS.includes(r.id));
  return tx(STORES, 'readwrite', t => {
    for (const s of STORES) {
      const os = t.objectStore(s);
      os.clear();
      for (const row of backup.data[s] || []) {
        if (!row || row.id === undefined) continue;
        if (s === 'settings' && LOCAL_ONLY_SETTINGS.includes(row.id)) continue;
        os.put(row);
      }
      if (s === 'settings') for (const row of keep) os.put(row);
    }
  });
}

export function clearAll() {
  return tx(STORES, 'readwrite', t => { for (const s of STORES) t.objectStore(s).clear(); });
}

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
