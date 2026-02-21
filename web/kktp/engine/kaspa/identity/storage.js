// storage.js
import { encryptMessage, decryptMessage } from "../crypto/encryption.js";

const DB_NAME = "KaspaWalletDB";
const STORE_NAME = "MetaDataStore";
const DB_VERSION = 2;

function waitForTransaction(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () =>
      reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

function deleteDatabase(dbName) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(dbName);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error("Delete failed"));
    req.onblocked = () =>
      reject(new Error(`Delete blocked for IndexedDB: ${dbName}`));
  });
}

function openRawDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "filename" });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };

    request.onerror = () => reject(request.error);
  });
}

/**
 * Initialize IndexedDB
 */
async function openDB() {
  let db = await openRawDB();

  if (db.objectStoreNames.contains(STORE_NAME)) {
    return db;
  }

  db.close();
  await deleteDatabase(DB_NAME);
  db = await openRawDB();

  if (!db.objectStoreNames.contains(STORE_NAME)) {
    db.close();
    throw new Error(
      `IndexedDB store \"${STORE_NAME}\" missing after repair in \"${DB_NAME}\"`,
    );
  }

  return db;
}

/**
 * Store wallet data securely in IndexedDB
 * @param {object} walletData - { filename, mnemonic, xprv }
 * @param {string} masterPassword - encryption key
 */
export async function storeWalletData(walletData, masterPassword) {
  const db = await openDB();
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);

    const encryptedPayload = encryptMessage(
      JSON.stringify(walletData),
      masterPassword,
    );

    store.put({
      filename: walletData.filename,
      payload: encryptedPayload,
    });

    await waitForTransaction(tx);
  } finally {
    db.close();
  }
}

/**
 * Load and decrypt wallet data from IndexedDB
 * @param {string} filename - key for the stored wallet
 * @param {string} masterPassword - decryption key
 * @returns {object} walletData
 */
export async function loadWalletData(filename, masterPassword) {
  const db = await openDB();
  try {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);

    return await new Promise((resolve, reject) => {
      const request = store.get(filename);
      request.onsuccess = () => {
        const record = request.result;
        if (!record) {
          reject(new Error(`No wallet found for filename: ${filename}`));
          return;
        }

        try {
          const plaintext = decryptMessage(record.payload, masterPassword);
          resolve(JSON.parse(plaintext));
        } catch (err) {
          const message =
            err && err.message ? err.message : "Unknown decrypt error";
          reject(new Error(`Failed to decrypt wallet data: ${message}`));
        }
      };
      request.onerror = () => reject(request.error);
      tx.onerror = () =>
        reject(tx.error || new Error("IndexedDB read transaction failed"));
      tx.onabort = () =>
        reject(tx.error || new Error("IndexedDB read transaction aborted"));
    });
  } finally {
    db.close();
  }
}

/**
 * Delete wallet data from IndexedDB by filename
 * @param {string} filename - key for the stored wallet
 * @returns {Promise<void>} Resolves when deletion is complete
 */
export async function deleteWalletData(filename) {
  // 1. Remove localStorage entries
  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.includes(filename)) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach((key) => localStorage.removeItem(key));

  // 2. Delete metadata DB used by this module
  await deleteDatabase(DB_NAME);

  // 3. Delete IndexedDB database used by Kaspa WASM
  await deleteDatabase("kaspa_wallet_db");
}
