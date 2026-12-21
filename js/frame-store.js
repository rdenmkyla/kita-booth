/*
 * Penyimpanan frame custom di IndexedDB (perangkat masing-masing).
 * Record: { id, name, kind:'custom', width, height, radius, slots, bgBlob, mime, createdAt, updatedAt }
 */
(function () {
  'use strict';

  const PB = window.PB;
  const DB_NAME = 'kita-booth';
  const DB_VERSION = 1;
  const STORE = 'frames';
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('Browser tidak mendukung penyimpanan lokal (IndexedDB)'));
        return;
      }
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { try { db.close(); } catch (e) { /* diam */ } dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan'));
      req.onblocked = () => reject(new Error('Penyimpanan lokal sedang dipakai tab lain'));
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
  }

  function requestToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Operasi penyimpanan gagal'));
    });
  }

  async function getAll() {
    try {
      const db = await openDB();
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      const all = await requestToPromise(req);
      return (all || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    } catch (e) {
      console.warn('[kita-booth] gagal baca frame custom:', e);
      return [];
    }
  }

  async function get(id) {
    try {
      const db = await openDB();
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(id);
      return await requestToPromise(req);
    } catch (e) {
      console.warn('[kita-booth] gagal ambil frame:', e);
      return undefined;
    }
  }

  async function save(record) {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readwrite');
    const req = tx.objectStore(STORE).put(record);
    await requestToPromise(req);
    // tunggu transaksi benar-benar selesai sebelum resolve
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan frame'));
      tx.onabort = () => reject(tx.error || new Error('Penyimpanan dibatalkan'));
    });
    return record;
  }

  async function remove(id) {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readwrite');
    const req = tx.objectStore(STORE).delete(id);
    await requestToPromise(req);
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal menghapus frame'));
      tx.onabort = () => reject(tx.error || new Error('Penghapusan dibatalkan'));
    });
  }

  PB.FrameStore = { getAll, get, save, remove };
})();
