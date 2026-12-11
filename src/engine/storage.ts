const STORAGE_SCHEMA_VERSION = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads current versioned arrays and migrates legacy raw arrays in memory. */
export function readStoredArray<T>(key: string, isItem: (value: unknown) => value is T, fallback: T[] = []): T[] {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    const items = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && parsed.version === STORAGE_SCHEMA_VERSION && Array.isArray(parsed.data)
        ? parsed.data
        : fallback;
    return items.filter(isItem);
  } catch {
    return fallback;
  }
}

/** Persists data with an explicit schema version; storage denial/quota is non-fatal. */
export function writeStoredArray<T>(key: string, data: T[]): boolean {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify({ version: STORAGE_SCHEMA_VERSION, data }));
    return true;
  } catch {
    return false;
  }
}

export function isRecordValue(value: unknown): value is Record<string, unknown> {
  return isRecord(value);
}

export function readStoredObject(key: string, fallback: Record<string, unknown>): Record<string, unknown> {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== STORAGE_SCHEMA_VERSION || !isRecord(parsed.data)) {
      return fallback;
    }
    return parsed.data;
  } catch {
    return fallback;
  }
}

export function writeStoredObject(key: string, data: Record<string, unknown>): boolean {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify({ version: STORAGE_SCHEMA_VERSION, data }));
    return true;
  } catch {
    return false;
  }
}
