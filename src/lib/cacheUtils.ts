// src/lib/cacheUtils.ts
import { useState, useEffect } from 'react';

export const PRODUCT_IMAGE_CACHE_NAME = 'palomar-product-images-v1';
const objectUrlMap = new Map<string, string>();
const imageMetaMap = new Map<
  string,
  { updatedAt: string | null; timestamp: number }
>();
const inFlightImageRequests = new Map<string, Promise<string | null>>();

export interface CacheableImageItem {
  url: string | null | undefined;
  updatedAt?: string | number | null;
  cacheKey?: string;
}

interface OfflineImageRecord {
  url: string;
  data: string;
  updatedAt?: string | null;
  timestamp: number;
}

const isRemoteHttpUrl = (val: string): boolean =>
  val.startsWith('http://') || val.startsWith('https://');

const isDirectLocalOrInlineUrl = (val: string): boolean =>
  val.startsWith('data:') ||
  val.startsWith('blob:') ||
  (!isRemoteHttpUrl(val) && val.startsWith('/'));

export const normalizeImageUpdatedAt = (
  updatedAt?: string | number | null
): string | null => {
  if (updatedAt === null || updatedAt === undefined) return null;
  const str = String(updatedAt).trim();
  return str.length > 0 ? str : null;
};

const resolveCacheKey = (url: string, cacheKey?: string): string => {
  const custom = typeof cacheKey === 'string' ? cacheKey.trim() : '';
  return custom || url.trim();
};

const isIncomingUpdatedAtNewer = (
  incoming: string | null,
  cachedUpdatedAt: string | null | undefined,
  cachedTimestamp?: number
): boolean => {
  if (!incoming) return false;
  if (cachedUpdatedAt && cachedUpdatedAt === incoming) return false;

  const incomingMs = Date.parse(incoming);
  if (cachedUpdatedAt) {
    const cachedMs = Date.parse(cachedUpdatedAt);
    if (!Number.isNaN(incomingMs) && !Number.isNaN(cachedMs)) {
      return incomingMs > cachedMs;
    }
    return true;
  }

  // Legacy cache entry stored without updatedAt: only invalidate if incoming update happened after cached timestamp
  if (
    !Number.isNaN(incomingMs) &&
    typeof cachedTimestamp === 'number' &&
    cachedTimestamp > 0
  ) {
    return incomingMs > cachedTimestamp;
  }

  return true;
};

/**
 * Synchronously retrieves an in-memory Object URL or data URL for an image if already resolved.
 */
export const getCachedImageUrlSync = (
  url: string | null | undefined,
  updatedAt?: string | number | null,
  cacheKey?: string
): string | null => {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (isDirectLocalOrInlineUrl(trimmed)) {
    return trimmed;
  }
  const key = resolveCacheKey(trimmed, cacheKey);
  const cached = objectUrlMap.get(key) || objectUrlMap.get(trimmed) || null;
  if (!cached) return null;

  const incoming = normalizeImageUpdatedAt(updatedAt);
  if (incoming) {
    const meta = imageMetaMap.get(key) || imageMetaMap.get(trimmed);
    const isOnline =
      typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (
      isOnline &&
      isIncomingUpdatedAtNewer(incoming, meta?.updatedAt, meta?.timestamp)
    ) {
      return null;
    }
  }

  return cached;
};

const PRODUCT_IMAGE_IDB_STORE = 'palomar_product_images_db';
let productImageDbPromise: Promise<IDBDatabase> | null = null;

export const revokeAllCachedBlobUrls = (): void => {
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
    objectUrlMap.clear();
    imageMetaMap.clear();
    inFlightImageRequests.clear();
    return;
  }
  objectUrlMap.forEach((value) => {
    if (typeof value === 'string' && value.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(value);
      } catch {}
    }
  });
  objectUrlMap.clear();
  imageMetaMap.clear();
  inFlightImageRequests.clear();
};

const openProductImageDB = (): Promise<IDBDatabase> => {
  if (productImageDbPromise) return productImageDbPromise;

  productImageDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      productImageDbPromise = null;
      return reject(new Error('IndexedDB not supported'));
    }
    const request = indexedDB.open(PRODUCT_IMAGE_IDB_STORE, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('images')) {
        db.createObjectStore('images', { keyPath: 'url' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {}
        productImageDbPromise = null;
      };
      db.onclose = () => {
        productImageDbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      productImageDbPromise = null;
      reject(request.error);
    };
  });

  return productImageDbPromise;
};

export const saveImageToOfflineCache = async (
  url: string,
  dataOrBlob: string | Blob,
  updatedAt?: string | number | null
): Promise<void> => {
  try {
    const db = await openProductImageDB();
    let dataToStore = dataOrBlob;
    if (dataOrBlob instanceof Blob) {
      dataToStore = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.readAsDataURL(dataOrBlob);
      });
    }
    const normalizedUpdatedAt = normalizeImageUpdatedAt(updatedAt);
    const now = Date.now();
    const tx = db.transaction('images', 'readwrite');
    const store = tx.objectStore('images');
    store.put({
      url,
      data: dataToStore as string,
      updatedAt: normalizedUpdatedAt,
      timestamp: now,
    } satisfies OfflineImageRecord);
    imageMetaMap.set(url, { updatedAt: normalizedUpdatedAt, timestamp: now });
  } catch {
    // Non-fatal if offline storage unavailable
  }
};

const getImageRecordFromOfflineCache = async (
  url: string
): Promise<OfflineImageRecord | null> => {
  try {
    const db = await openProductImageDB();
    return new Promise((resolve) => {
      const tx = db.transaction('images', 'readonly');
      const store = tx.objectStore('images');
      const req = store.get(url);
      req.onsuccess = () =>
        resolve((req.result as OfflineImageRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

export const getImageFromOfflineCache = async (
  url: string
): Promise<string | null> => {
  const rec = await getImageRecordFromOfflineCache(url);
  return rec ? rec.data : null;
};

export const invalidateCachedImage = async (
  urlOrKey: string | null | undefined
): Promise<void> => {
  if (!urlOrKey || typeof window === 'undefined') return;
  const key = urlOrKey.trim();
  if (!key) return;

  objectUrlMap.delete(key);
  imageMetaMap.delete(key);
  nonCorsUrls.delete(key);

  try {
    const db = await openProductImageDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('images', 'readwrite');
      const store = tx.objectStore('images');
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {}

  try {
    if ('caches' in window) {
      const cache = await caches.open(PRODUCT_IMAGE_CACHE_NAME);
      await cache.delete(key);
    }
  } catch {}
};

const nonCorsUrls = new Set<string>();

/**
 * Retrieves a cached image URL. Checks in-memory, IndexedDB, and CacheStorage,
 * and automatically invalidates & re-fetches if `updatedAt` is newer than the cached copy.
 */
export const getCachedImageUrl = async (
  url: string | null | undefined,
  updatedAt?: string | number | null,
  cacheKey?: string
): Promise<string | null> => {
  if (!url || typeof window === 'undefined') return url || null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  if (isDirectLocalOrInlineUrl(trimmed)) {
    return trimmed;
  }

  const key = resolveCacheKey(trimmed, cacheKey);
  const incomingUpdatedAt = normalizeImageUpdatedAt(updatedAt);
  const isOnline =
    typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  // 0. Check in-memory cache first
  const memUrl = objectUrlMap.get(key);
  if (memUrl) {
    const memMeta = imageMetaMap.get(key);
    const staleInMem =
      isOnline &&
      isIncomingUpdatedAtNewer(
        incomingUpdatedAt,
        memMeta?.updatedAt,
        memMeta?.timestamp
      );
    if (!staleInMem) {
      if (incomingUpdatedAt && !memMeta?.updatedAt) {
        imageMetaMap.set(key, {
          updatedAt: incomingUpdatedAt,
          timestamp: memMeta?.timestamp || Date.now(),
        });
      }
      return memUrl;
    }
  }

  const requestKey = `${key}::${incomingUpdatedAt || ''}`;
  const existingFlight = inFlightImageRequests.get(requestKey);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async (): Promise<string | null> => {
    let fallbackCachedUrl: string | null = memUrl || null;

    // 1. Check IndexedDB offline store
    const idbRecord = await getImageRecordFromOfflineCache(key);
    if (idbRecord?.data) {
      fallbackCachedUrl = idbRecord.data;
      const staleInIdb =
        isOnline &&
        isIncomingUpdatedAtNewer(
          incomingUpdatedAt,
          idbRecord.updatedAt,
          idbRecord.timestamp
        );
      if (!staleInIdb) {
        objectUrlMap.set(key, idbRecord.data);
        const resolvedMetaUpdatedAt =
          idbRecord.updatedAt || incomingUpdatedAt || null;
        imageMetaMap.set(key, {
          updatedAt: resolvedMetaUpdatedAt,
          timestamp: idbRecord.timestamp || Date.now(),
        });
        if (!idbRecord.updatedAt && incomingUpdatedAt) {
          saveImageToOfflineCache(
            key,
            idbRecord.data,
            incomingUpdatedAt
          ).catch(() => {});
        }
        return idbRecord.data;
      }
    }

    if (nonCorsUrls.has(trimmed)) {
      return fallbackCachedUrl || trimmed;
    }

    // 2. Check CacheStorage or fetch remotely
    if ('caches' in window) {
      try {
        const cache = await caches.open(PRODUCT_IMAGE_CACHE_NAME);
        const cachedMeta = imageMetaMap.get(key) || idbRecord;
        const needRefreshForTimestamp =
          isOnline &&
          isIncomingUpdatedAtNewer(
            incomingUpdatedAt,
            cachedMeta?.updatedAt,
            cachedMeta?.timestamp
          );

        if (!needRefreshForTimestamp) {
          const cachedResponse =
            (await cache.match(key)) ||
            (key !== trimmed ? await cache.match(trimmed) : undefined);

          if (cachedResponse) {
            const blob = await cachedResponse.blob();
            const objectUrl = URL.createObjectURL(blob);
            objectUrlMap.set(key, objectUrl);
            imageMetaMap.set(key, {
              updatedAt: incomingUpdatedAt,
              timestamp: Date.now(),
            });
            saveImageToOfflineCache(key, blob, incomingUpdatedAt).catch(
              () => {}
            );
            return objectUrl;
          }
        }

        if (isOnline && isRemoteHttpUrl(trimmed)) {
          try {
            const fetchResponse = await fetch(trimmed, {
              mode: 'cors',
              cache: needRefreshForTimestamp ? 'reload' : 'default',
            });
            if (fetchResponse.ok) {
              try {
                await cache.put(key, fetchResponse.clone());
              } catch {}
              const blob = await fetchResponse.blob();
              const objectUrl = URL.createObjectURL(blob);
              objectUrlMap.set(key, objectUrl);
              imageMetaMap.set(key, {
                updatedAt: incomingUpdatedAt,
                timestamp: Date.now(),
              });
              saveImageToOfflineCache(key, blob, incomingUpdatedAt).catch(
                () => {}
              );
              return objectUrl;
            }
          } catch {
            if (fallbackCachedUrl) return fallbackCachedUrl;
            nonCorsUrls.add(trimmed);
            return trimmed;
          }
        }
      } catch (err) {
        console.warn('Error reading from image cache:', err);
      }
    } else if (isOnline && isRemoteHttpUrl(trimmed)) {
      // Fallback for environments without CacheStorage (still persist to IndexedDB)
      try {
        const fetchResponse = await fetch(trimmed, {
          mode: 'cors',
          cache: 'reload',
        });
        if (fetchResponse.ok) {
          const blob = await fetchResponse.blob();
          const objectUrl = URL.createObjectURL(blob);
          objectUrlMap.set(key, objectUrl);
          imageMetaMap.set(key, {
            updatedAt: incomingUpdatedAt,
            timestamp: Date.now(),
          });
          saveImageToOfflineCache(key, blob, incomingUpdatedAt).catch(() => {});
          return objectUrl;
        }
      } catch {
        if (fallbackCachedUrl) return fallbackCachedUrl;
        nonCorsUrls.add(trimmed);
        return trimmed;
      }
    }

    return fallbackCachedUrl || trimmed;
  })();

  inFlightImageRequests.set(requestKey, task);
  try {
    return await task;
  } finally {
    inFlightImageRequests.delete(requestKey);
  }
};

/**
 * Prefetches and caches image URLs with optional `updatedAt` timestamps into Cache Storage and IndexedDB.
 */
export const prefetchImagesWithMeta = async (
  items: CacheableImageItem[]
): Promise<void> => {
  if (typeof window === 'undefined' || items.length === 0) return;

  const deduped = new Map<string, CacheableImageItem>();
  for (const item of items) {
    if (!item?.url || typeof item.url !== 'string') continue;
    const trimmed = item.url.trim();
    if (!isRemoteHttpUrl(trimmed)) continue;
    const key = resolveCacheKey(trimmed, item.cacheKey);
    const incoming = normalizeImageUpdatedAt(item.updatedAt);
    const cachedMeta = imageMetaMap.get(key);
    const isStale = isIncomingUpdatedAtNewer(
      incoming,
      cachedMeta?.updatedAt,
      cachedMeta?.timestamp
    );
    if (!objectUrlMap.has(key) || isStale) {
      deduped.set(key, {
        url: trimmed,
        updatedAt: incoming,
        cacheKey: item.cacheKey,
      });
    }
  }

  const queue = Array.from(deduped.values());
  if (queue.length === 0) return;

  try {
    const BATCH_SIZE = 6;
    for (let i = 0; i < queue.length; i += BATCH_SIZE) {
      const batch = queue.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (item) => {
          try {
            await getCachedImageUrl(item.url, item.updatedAt, item.cacheKey);
          } catch {}
        })
      );
    }
  } catch (err) {
    console.warn('Failed to prefetch images:', err);
  }
};

/**
 * Prefetches and caches product/member image URLs into Cache Storage and IndexedDB in the background.
 */
export const prefetchProductImages = async (
  urlsOrItems: (string | null | undefined | CacheableImageItem)[]
): Promise<void> => {
  const normalized: CacheableImageItem[] = [];
  for (const entry of urlsOrItems) {
    if (!entry) continue;
    if (typeof entry === 'string') {
      normalized.push({ url: entry });
    } else if (typeof entry === 'object' && 'url' in entry) {
      normalized.push(entry);
    }
  }
  await prefetchImagesWithMeta(normalized);
};

/**
 * React hook for resolving and caching an image URL with `updated_at` timestamp invalidation.
 */
export const useCachedImage = (
  url: string | null | undefined,
  updatedAt?: string | number | null,
  cacheKey?: string
): string | null => {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => {
    if (!url || !url.trim()) return null;
    const trimmed = url.trim();
    if (isDirectLocalOrInlineUrl(trimmed)) return trimmed;
    return getCachedImageUrlSync(trimmed, updatedAt, cacheKey) || trimmed;
  });

  useEffect(() => {
    let isCancelled = false;

    if (!url || !url.trim()) {
      setResolvedSrc(null);
      return;
    }

    const trimmed = url.trim();
    if (isDirectLocalOrInlineUrl(trimmed)) {
      setResolvedSrc(trimmed);
      return;
    }

    const syncHit = getCachedImageUrlSync(trimmed, updatedAt, cacheKey);
    if (syncHit) {
      setResolvedSrc(syncHit);
      return;
    }

    // Show immediate fallback only if nothing cached yet
    setResolvedSrc((prev) => prev || trimmed);

    getCachedImageUrl(trimmed, updatedAt, cacheKey)
      .then((cached) => {
        if (!isCancelled && cached) {
          setResolvedSrc(cached);
        }
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
    };
  }, [url, updatedAt, cacheKey]);

  return resolvedSrc;
};

import { clearVaultDatabase } from './offlineVault';

/**
 * Whitelist check to preserve user preferences (theme, user agreement, notifications, version info, etc.)
 * while purging all sensitive gym, financial, member, and token cache data.
 */
export const isUserPreferenceKey = (key: string): boolean => {
  const PRESERVED_EXACT_KEYS = new Set([
    'theme',
    'palomar_user_agreement_accepted',
    'palomar_remembered_login',
    'palomar_seen_notification_ids',
    'preferred_camera_id',
    'palomar_oauth_login_pending',
  ]);

  if (PRESERVED_EXACT_KEYS.has(key)) return true;

  const PRESERVED_PREFIXES = [
    'palomar_user_agreement',
    'palomar_seen_notification',
    'palomar_remembered_login',
    'preferred_camera',
    'palomar_guide',
    'palomar_version',
    'palomar_dismissed_version',
    'palomar_whats_new',
    'palomar_app_version',
    'palomar_pwa',
    'palomar_battery',
    'theme',
  ];

  return PRESERVED_PREFIXES.some((prefix) => key.startsWith(prefix));
};

/**
 * Clears all cookies accessible via document.cookie
 */
export const clearAllCookies = (): void => {
  if (typeof document === 'undefined') return;
  const cookies = document.cookie.split(';');
  for (const cookie of cookies) {
    const eqPos = cookie.indexOf('=');
    const rawName = eqPos > -1 ? cookie.slice(0, eqPos) : cookie;
    const name = rawName.trim();
    if (!name) continue;

    const expiredBase = '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/;';
    document.cookie = `${name}${expiredBase}`;
    document.cookie = `${name}${expiredBase} SameSite=Lax;`;
    document.cookie = `${name}${expiredBase} SameSite=Lax; Secure;`;

    const encoded = encodeURIComponent(name);
    if (encoded !== name) {
      document.cookie = `${encoded}${expiredBase}`;
      document.cookie = `${encoded}${expiredBase} SameSite=Lax;`;
      document.cookie = `${encoded}${expiredBase} SameSite=Lax; Secure;`;
    }
  }
};

/**
 * Purges the offline transactions vault and any cached IndexedDB databases
 */
export const purgeAllIndexedDB = async (): Promise<void> => {
  try {
    await clearVaultDatabase();
  } catch (err) {
    console.warn('Error clearing vault database:', err);
  }

  if (typeof window !== 'undefined' && window.indexedDB) {
    try {
      if (typeof indexedDB.databases === 'function') {
        const dbs = await indexedDB.databases();
        for (const dbInfo of dbs) {
          if (dbInfo.name && dbInfo.name !== 'palomar_offline_vault_v1') {
            indexedDB.deleteDatabase(dbInfo.name);
          }
        }
      }
    } catch (err) {
      console.warn('Error deleting databases:', err);
    }
  }
};

/**
 * Comprehensive cleanup of exposed sensitive data across sessionStorage,
 * non-whitelisted localStorage items, cookies, IndexedDB, and Cache Storage.
 */
export const clearSensitiveAppData = async (): Promise<void> => {
  if (typeof window === 'undefined') return;

  try {
    sessionStorage.clear();
  } catch (err) {
    console.warn('Failed to clear sessionStorage:', err);
  }

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && !isUserPreferenceKey(key)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (err) {
    console.warn('Failed to clean localStorage:', err);
  }

  try {
    clearAllCookies();
  } catch (err) {
    console.warn('Failed to clear cookies:', err);
  }

  try {
    revokeAllCachedBlobUrls();
  } catch {}

  try {
    await purgeAllIndexedDB();
  } catch (err) {
    console.warn('Failed to purge IndexedDB:', err);
  }

  productImageDbPromise = null;

  try {
    if ('caches' in window) {
      await caches.delete(PRODUCT_IMAGE_CACHE_NAME);
    }
  } catch (err) {
    console.warn('Failed to delete cache storage:', err);
  }
};

/**
 * Clears all cached data in sessionStorage (especially sales, logbook, and attendance)
 * to prevent stale data after a database restore or rollback.
 */
export const clearAppCaches = () => {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;

    const keysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (
        key &&
        (key.startsWith('sales_') ||
          key.startsWith('logbook_') ||
          key.startsWith('members_') ||
          key.startsWith('attendance_') ||
          key.startsWith('incident_') ||
          key.startsWith('products_') ||
          key.startsWith('cards_') ||
          key.startsWith('subscriptions_') ||
          key.includes('sanitized'))
      ) {
        keysToRemove.push(key);
      }
    }

    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch (err) {
    console.warn('Failed to clear app cache:', err);
  }
};