/// <reference types="vite/client" />

export type FretlabDesktopYoutubeResult =
  | { ok: true; bytes: Uint8Array; fileName: string }
  | { ok: false; error: string };

export interface FretlabDesktopBridge {
  hasYtDlp(): Promise<boolean>;
  fetchYoutubeAudio(url: string): Promise<FretlabDesktopYoutubeResult>;
}

declare global {
  interface Window {
    fretlabDesktop?: FretlabDesktopBridge;
  }
}
