function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    const request = window.indexedDB.deleteDatabase(name);
    // A database that is still in use is deleted as soon as the page is left.
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
}

/** Removes everything that Sara keeps in this browser, except the sign-in. */
export async function clearBrowserData(): Promise<void> {
  for (const key of Object.keys(window.localStorage)) {
    if (!key.startsWith("sb-")) window.localStorage.removeItem(key);
  }
  window.sessionStorage.clear();
  const databases = (await window.indexedDB.databases?.()) ?? [];
  await Promise.all(databases.map(({ name = "" }) => deleteDatabase(name)));
}
