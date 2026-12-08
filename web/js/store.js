// What stays on the phone: read articles and kept articles (IndexedDB).
// Nothing here is ever sent anywhere, and an app update never clears it.

const NAME = "veille";
const VERSION = 1;
const READ_KEPT_DAYS = 60;
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      for (const store of ["read", "saved"]) {
        if (!request.result.objectStoreNames.contains(store)) {
          request.result.createObjectStore(store, { keyPath: "link" });
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function run(store, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = work(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request ? request.result : undefined);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** Links already read. Old marks are dropped: articles leave the app after 30 days. */
export async function readSet() {
  const rows = await run("read", "readonly", (store) => store.getAll());
  const limit = Date.now() - READ_KEPT_DAYS * 864e5;
  const old = rows.filter((row) => row.at < limit).map((row) => row.link);
  if (old.length > 0) {
    await run("read", "readwrite", (store) => {
      for (const link of old) store.delete(link);
    });
  }
  return new Set(rows.filter((row) => row.at >= limit).map((row) => row.link));
}

export function markRead(links) {
  const at = Date.now();
  return run("read", "readwrite", (store) => {
    for (const link of links) store.put({ link, at });
  });
}

/** Keeps a full copy: the article stays readable after it leaves the 30-day history. */
export function save(entry) {
  return run("saved", "readwrite", (store) => store.put(entry));
}

export function unsave(link) {
  return run("saved", "readwrite", (store) => store.delete(link));
}

export async function savedList() {
  const rows = await run("saved", "readonly", (store) => store.getAll());
  return rows.sort((a, b) => b.savedAt - a.savedAt);
}
