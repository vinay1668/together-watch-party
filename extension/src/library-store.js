let database;
async function db() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('together-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets', {keyPath:'id'});
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  return database;
}
export async function assets() {
  const database = await db();
  return new Promise((resolve,reject) => { const r = database.transaction('assets').objectStore('assets').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}
export async function saveAsset(asset) {
  const database = await db();
  return new Promise((resolve,reject) => { const tx = database.transaction('assets','readwrite'); tx.objectStore('assets').put(asset); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
}
export async function removeAsset(id) {
  const database = await db();
  return new Promise((resolve,reject) => { const tx = database.transaction('assets','readwrite'); tx.objectStore('assets').delete(id); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
}
