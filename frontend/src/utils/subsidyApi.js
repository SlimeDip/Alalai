const CACHED_SUBSIDIES_KEY = 'alalai_subsidy_catalog';

export async function fetchSubsidyCatalog() {
  try {
    const response = await fetch('/api/subsidies');
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.success || !Array.isArray(payload.subsidies)) {
      throw new Error(payload.error || 'Unable to load the aid programs.');
    }
    try {
      localStorage.setItem(CACHED_SUBSIDIES_KEY, JSON.stringify(payload.subsidies));
    } catch (error) {
      console.warn('Unable to cache the aid program catalog:', error);
    }
    return payload.subsidies;
  } catch (error) {
    try {
      const cached = localStorage.getItem(CACHED_SUBSIDIES_KEY);
      if (cached) {
        const subsidies = JSON.parse(cached);
        if (Array.isArray(subsidies)) return subsidies;
      }
    } catch (cacheError) {
      console.warn('Unable to read the cached aid program catalog:', cacheError);
    }
    throw error;
  }
}
