import type { ProgressionPreset, SongProject } from './theory';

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

/** Supported string counts for fretted instruments (4-8 strings, MIDI 0-127). */
export function isSupportedStringsMidi(value: unknown): value is number[] {
  return Array.isArray(value) &&
    value.length >= 4 &&
    value.length <= 8 &&
    value.every((midi) => typeof midi === 'number' && Number.isFinite(midi) && midi >= 0 && midi <= 127);
}

/** Type guard for saved jam progressions (Backing Studio room library). */
export function isSavedJam(value: unknown): value is ProgressionPreset {
  return isRecord(value) && typeof value.id === 'string' && typeof value.title === 'string' &&
    typeof value.bpm === 'number' && Array.isArray(value.bars) &&
    value.bars.every((bar) => isRecord(bar) && typeof bar.chord === 'string' && typeof bar.beats === 'number');
}

/** Type guard for saved songs (Song Maker room library). */
export function isSavedSong(value: unknown): value is SongProject {
  return isRecord(value) && typeof value.id === 'string' && typeof value.title === 'string' &&
    typeof value.bpm === 'number' && Array.isArray(value.sections) &&
    value.sections.every((section) => isRecord(section) && Array.isArray(section.chords) &&
      section.chords.every((chord) => typeof chord === 'string'));
}

export const WORKSPACE_BUNDLE_FORMAT = 'fretlab-project';
export const WORKSPACE_BUNDLE_VERSION = 1;

export interface WorkspaceBundleLibraries {
  savedJams: ProgressionPreset[];
  savedSongs: SongProject[];
  masteredKeys: string[];
}

export interface WorkspaceBundle {
  format: typeof WORKSPACE_BUNDLE_FORMAT;
  version: typeof WORKSPACE_BUNDLE_VERSION;
  exportedAt: string;
  workspace: Record<string, unknown>;
  libraries: WorkspaceBundleLibraries;
}

/** Builds a portable .fretlab.json bundle: workspace settings + room libraries. */
export function buildWorkspaceBundle(
  workspace: Record<string, unknown>,
  libraries: WorkspaceBundleLibraries,
  exportedAt: string = new Date().toISOString(),
): WorkspaceBundle {
  return {
    format: WORKSPACE_BUNDLE_FORMAT,
    version: WORKSPACE_BUNDLE_VERSION,
    exportedAt,
    workspace,
    libraries,
  };
}

export interface ParsedWorkspaceBundle {
  workspace: Record<string, unknown>;
  /** Null for legacy bundles exported before room libraries were included. */
  libraries: WorkspaceBundleLibraries | null;
}

/**
 * Validates a parsed .fretlab.json bundle. Returns null for unsupported
 * format/version or a missing workspace object. Library entries are
 * filtered through the same guards used for local persistence.
 */
export function parseWorkspaceBundle(value: unknown): ParsedWorkspaceBundle | null {
  if (!isRecord(value)) return null;
  if (value.format !== WORKSPACE_BUNDLE_FORMAT || value.version !== WORKSPACE_BUNDLE_VERSION) return null;
  if (!isRecord(value.workspace)) return null;

  let libraries: WorkspaceBundleLibraries | null = null;
  if (isRecord(value.libraries)) {
    const raw = value.libraries;
    libraries = {
      savedJams: Array.isArray(raw.savedJams) ? raw.savedJams.filter(isSavedJam) : [],
      savedSongs: Array.isArray(raw.savedSongs) ? raw.savedSongs.filter(isSavedSong) : [],
      masteredKeys: Array.isArray(raw.masteredKeys)
        ? raw.masteredKeys.filter((key): key is string => typeof key === 'string')
        : [],
    };
  }

  return { workspace: value.workspace, libraries };
}
