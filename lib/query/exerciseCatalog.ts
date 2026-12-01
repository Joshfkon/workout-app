/**
 * The exercise library's cached catalog (Train → Exercises). It is cached for
 * 24h and persisted to IndexedDB, so anything that adds or changes an
 * exercise must invalidate it or the library keeps showing the old list —
 * a just-saved custom exercise was missing from search, even after a relaunch.
 */
export const EXERCISE_CATALOG_KEY = ['exercises', 'catalog'] as const;
