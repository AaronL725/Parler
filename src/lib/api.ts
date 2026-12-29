// Typed access to the Rust backend. The shapes mirror src-tauri/src.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { LanguagePref } from "../i18n";

export type ShortcutMode = "smart" | "hold" | "toggle";
export type Output = "paste" | "copy";
export type UiLanguage = LanguagePref;
export type Theme = "system" | "light" | "dark";

export interface Settings {
  onboarded: boolean;
  provider: string;
  apiKeys: Record<string, string>;
  models: Record<string, string>;
  customBaseUrl: string;
  magpieBaseUrl: string;
  liveDictation: boolean;
  language: string;
  vocabulary: string;
  shortcut: string;
  shortcutMode: ShortcutMode;
  microphone: string | null;
  output: Output;
  sounds: boolean;
  /** Mutes the computer's sound while recording. */
  muteAudio: boolean;
  uiLanguage: UiLanguage;
  theme: Theme;
}

export interface Provider {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  requiresApiKey: boolean;
  apiKeyUrl: string | null;
}

export type TranscribeError =
  | { kind: "unknownProvider" }
  | { kind: "missingApiKey"; provider: string }
  | { kind: "missingBaseUrl" }
  | { kind: "unauthorized"; provider: string }
  | { kind: "rateLimited"; provider: string }
  | { kind: "offline"; provider: string }
  | { kind: "timeout"; provider: string }
  | { kind: "rejected"; provider: string; status: number; message: string }
  | { kind: "invalidResponse"; provider: string }
  /** Transcribing on this computer: the chosen model isn't downloaded. */
  | { kind: "modelMissing"; provider: string }
  /** Transcribing on this computer: the engine itself failed. */
  | { kind: "localFailed"; provider: string; detail: string };

export interface TranscriptionModels {
  listed: string[];
  suggested: string | null;
}

export const MAGPIE = "magpie";

/** The provider id of transcription on this computer. */
export const LOCAL = "local";

export type LocalModelId = "parakeet-ultra" | "whisper-large-v3-turbo";

/** Why a model's download stopped. */
export interface LocalModelError {
  kind: "offline" | "disk" | "checksum" | "other";
  detail?: string;
}

/** Where a model stands on this computer, read from its files. */
export type LocalModelState =
  | { state: "missing" }
  | { state: "downloading"; downloaded: number; total: number }
  | { state: "verifying" }
  | { state: "ready" }
  | { state: "failed"; error: LocalModelError };

/** Where the engine runs, or will run once a model loads. */
export interface LocalBackend {
  kind: "metal" | "vulkan" | "cpu";
  /** "Apple M4", "AMD Radeon 780M"… */
  device: string;
}

/** A model that transcribes on this computer, downloaded on demand. */
export interface LocalModel {
  id: LocalModelId;
  /** "Parakeet Ultra". */
  name: string;
  sizeBytes: number;
  /** ISO 639-1 codes; `null` for every language. */
  languages: string[] | null;
  /** The best one for the current language settings. */
  recommended: boolean;
  supportsVocabulary: boolean;
  state: LocalModelState;
  /** What the loaded model runs on ("Metal · Apple M4", "Vulkan · AMD Radeon 780M", "CPU"); `null` when not loaded. */
  backend?: string | null;
}

export type UpdateError =
  | { kind: "offline" }
  | { kind: "unsupported" }
  | { kind: "signature" }
  | { kind: "failed"; detail: string };

/** Where updates stand (see src-tauri/src/updates.rs). */
export type UpdateStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "upToDate" }
  | { state: "available"; version: string }
  | { state: "downloading"; version: string; progress: number | null }
  | { state: "restarting"; version: string; waiting: boolean }
  | { state: "failed"; error: UpdateError; version: string | null }
  | { state: "disabled" };

export type PasteError =
  | { kind: "noClipboard" }
  | { kind: "needsAccessibility" }
  | { kind: "failed"; detail: string };

export type Problem =
  | { kind: "transcription"; error: TranscribeError }
  | { kind: "microphone"; detail: string }
  /** The system's privacy settings keep Parler from the microphone. */
  | { kind: "microphoneDenied" }
  /** A whole recording of digital silence: muted, or not allowed to hear. */
  | { kind: "noSound" }
  | { kind: "paste"; error: PasteError }
  | { kind: "shortcut"; shortcut: string; detail: string };

/** Whether the system lets Parler use the microphone (see src-tauri/src/audio.rs). */
export type MicrophoneAccess = "granted" | "denied" | "notDetermined" | "unknown";

export type DictationState = "idle" | "recording" | "transcribing";

export interface Status {
  state: DictationState;
  problem: Problem | null;
  /** The dictation the problem is about waits to be sent again. */
  canRetry: boolean;
}

/** A dictation that couldn't be sent, kept on this computer until it is. */
export interface Unsent {
  /** When it was recorded, in Unix milliseconds. */
  id: number;
  durationMs: number;
  /** Why the last attempt failed. */
  error: TranscribeError;
}

export interface HistoryEntry {
  id: number;
  text: string;
  durationMs: number;
  provider: string;
}

export interface Stats {
  dictations: number;
  words: number;
  speechMs: number;
}

export interface Microphone {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface TrayLabels {
  open: string;
  toggle: string;
  copyLast: string;
  history: string;
  update: string;
  updating: string;
  quit: string;
}

export interface AppInfo {
  platform: "macos" | "windows" | "linux" | string;
  version: string;
}

export type OverlayPhase =
  | "connecting"
  | "recording"
  | "transcribing"
  | "empty"
  | "error"
  | "hidden";

export interface OverlayEvent {
  phase: OverlayPhase;
  sounds: boolean;
  problem: Problem | null;
}

export type OverlayHint = "escapeAgain" | "noSound";

/** A short message on the pill while the dictation goes on. */
export interface OverlayHintEvent {
  /** `null` takes a kept hint away. */
  hint: OverlayHint | null;
  /** `null` keeps the hint until it is taken away or the phase changes. */
  durationMs: number | null;
  sounds: boolean;
}

export const api = {
  appInfo: () => invoke<AppInfo>("app_info"),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) =>
    invoke<Settings>("save_settings", { settings }),
  getProviders: () => invoke<Provider[]>("get_providers"),
  listTranscriptionModels: (provider: string, baseUrl: string, apiKey: string) =>
    invoke<TranscriptionModels>("list_transcription_models", { provider, baseUrl, apiKey }),
  testProvider: (settings: Settings) =>
    invoke<null>("test_provider", { settings }),
  listMicrophones: () => invoke<Microphone[]>("list_microphones"),
  getHistory: () => invoke<HistoryEntry[]>("get_history"),
  getStats: () => invoke<Stats>("get_stats"),
  deleteHistoryEntry: (id: number) => invoke("delete_history_entry", { id }),
  clearHistory: () => invoke("clear_history"),
  copyText: (text: string) => invoke("copy_text", { text }),
  getStatus: () => invoke<Status>("get_status"),
  toggleDictation: () => invoke("toggle_dictation"),
  /** Sends an unsent dictation again: `id`, or the one that just failed. */
  retryDictation: (id?: number) => invoke("retry_dictation", { id: id ?? null }),
  getPending: () => invoke<Unsent[]>("get_pending"),
  deletePending: (id: number) => invoke("delete_pending", { id }),
  microphoneAccess: () => invoke<MicrophoneAccess>("microphone_access"),
  openMicrophoneSettings: () => invoke("open_microphone_settings"),
  openAccessibilitySettings: () => invoke("open_accessibility_settings"),
  setTrayLabels: (labels: TrayLabels) => invoke("set_tray_labels", { labels }),
  suspendShortcut: () => invoke("suspend_shortcut"),
  resumeShortcut: () => invoke("resume_shortcut"),
  /** macOS: what the system does with a 🌐 press (0 = nothing, null = its default). */
  globeKey: () => invoke<{ action: number | null }>("globe_key"),
  openKeyboardSettings: () => invoke("open_keyboard_settings"),
  updateStatus: () => invoke<UpdateStatus>("update_status"),
  checkForUpdate: () => invoke<UpdateStatus>("check_for_update"),
  installUpdate: () => invoke<null>("install_update"),
  revealLog: () => invoke<null>("reveal_log"),
  localModels: () => invoke<LocalModel[]>("local_models"),
  /** Starts or resumes a download in the background; progress arrives as events. */
  downloadLocalModel: (id: LocalModelId) => invoke<null>("download_local_model", { id }),
  /** Stops a download; what came is kept for later. */
  cancelLocalModelDownload: (id: LocalModelId) => invoke<null>("cancel_local_model_download", { id }),
  deleteLocalModel: (id: LocalModelId) => invoke<null>("delete_local_model", { id }),
  /** Where models run on this computer, even before one loads; `null` if the engine couldn't start. */
  localBackend: () => invoke<LocalBackend | null>("local_backend"),
};

export const events = {
  update: (handler: (status: UpdateStatus) => void): Promise<UnlistenFn> =>
    listen<UpdateStatus>("parler://update", (e) => handler(e.payload)),
  status: (handler: (status: Status) => void): Promise<UnlistenFn> =>
    listen<Status>("parler://status", (e) => handler(e.payload)),
  history: (handler: (entries: HistoryEntry[]) => void): Promise<UnlistenFn> =>
    listen<HistoryEntry[]>("parler://history", (e) => handler(e.payload)),
  pending: (handler: (unsent: Unsent[]) => void): Promise<UnlistenFn> =>
    listen<Unsent[]>("parler://pending", (e) => handler(e.payload)),
  /** The tray asks the window to show a page. */
  navigate: (handler: (page: string) => void): Promise<UnlistenFn> =>
    listen<string>("parler://navigate", (e) => handler(e.payload)),
  stats: (handler: (stats: Stats) => void): Promise<UnlistenFn> =>
    listen<Stats>("parler://stats", (e) => handler(e.payload)),
  overlay: (handler: (event: OverlayEvent) => void): Promise<UnlistenFn> =>
    listen<OverlayEvent>("parler://overlay", (e) => handler(e.payload)),
  level: (handler: (level: number) => void): Promise<UnlistenFn> =>
    listen<number>("parler://level", (e) => handler(e.payload)),
  overlayHint: (handler: (event: OverlayHintEvent) => void): Promise<UnlistenFn> =>
    listen<OverlayHintEvent>("parler://overlay-hint", (e) => handler(e.payload)),
  /** Every local model, whenever one changes (download progress included). */
  localModels: (handler: (models: LocalModel[]) => void): Promise<UnlistenFn> =>
    listen<LocalModel[]>("parler://local-models", (e) => handler(e.payload)),
};

/** The model a provider will use with these settings. */
export function modelFor(settings: Settings, provider: Provider): string {
  return settings.models[provider.id]?.trim() || provider.defaultModel;
}
