// Run in DevTools on the preview's version.json page with Pin Synth closed.
(async () => {
  if (!location.pathname.endsWith('/version.json')) throw Error('Open the preview’s version.json page first.');
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('pin-synth-storage-v2');
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => console.warn('Close other Pin Synth tabs and windows to finish the purge.');
  });
  localStorage.removeItem('pin-synth-pagehide-journal-v2');
  const root = await navigator.storage.getDirectory();
  await root.removeEntry('pin-synth-projects-v2', {recursive:true}).catch(error => {
    if (error.name !== 'NotFoundError') throw error;
  });
  return 'Pin Synth preview storage purged.';
})();
