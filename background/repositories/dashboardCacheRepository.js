(() => {
  const KEY = 'dashboardCache';
  // Dados de alunos não devem ficar indefinidamente no armazenamento local:
  // o cache expira em 12 horas e é limpo na próxima leitura após o prazo.
  const MAX_AGE_MS = 12 * 60 * 60 * 1000;

  self.DashboardCacheRepository = Object.freeze({
    async get() {
      const stored = await chrome.storage.local.get(KEY);
      const cached = stored[KEY] || null;
      if (!cached) return null;

      const fetchedAt = Date.parse(cached.fetchedAt);
      if (!Number.isFinite(fetchedAt) || Date.now() - fetchedAt > MAX_AGE_MS) {
        await chrome.storage.local.remove(KEY);
        return null;
      }
      return cached;
    },

    set(data) {
      return chrome.storage.local.set({
        [KEY]: { data, fetchedAt: new Date().toISOString() },
      });
    },

    clear() {
      return chrome.storage.local.remove(KEY);
    },
  });
})();
