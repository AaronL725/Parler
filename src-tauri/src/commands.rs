//! What the windows can ask of the backend.

use crate::audio::{self, Microphone, MicrophoneAccess};
use crate::dictation::{Dictation, Event, Status, StatusState};
use crate::history::{self, Entry, History, Stats};
use crate::local::{self, Backend, LocalModel};
use crate::paste::{self, PasteError};
use crate::pending::Unsent;
use crate::providers::{self, Provider, Request, TranscribeError};
use crate::settings::{Settings, SettingsStore};
use crate::updates::{self, UpdateError, UpdateStatus, Updates};
use crate::{shortcut, tray};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    platform: &'static str,
    version: &'static str,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        platform: std::env::consts::OS,
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
pub fn get_settings(store: State<SettingsStore>) -> Settings {
    store.get()
}

/// Saves the settings, registering a changed shortcut first: if the new one
/// can't be registered nothing is saved.
#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<Settings, String> {
    let store = app.state::<SettingsStore>();
    let previous = store.get();
    let changed = settings.shortcut != previous.shortcut;
    if changed {
        shortcut::replace(&app, &previous.shortcut, &settings.shortcut)?;
    }
    if let Err(error) = store.set(settings.clone()) {
        if changed {
            shortcut::replace(&app, &settings.shortcut, &previous.shortcut)?;
        }
        return Err(error.to_string());
    }
    if changed {
        shortcut::clear_problem(&app);
    }
    if settings.provider != previous.provider
        || (settings.provider == local::ID
            && local::chosen(&settings).id != local::chosen(&previous).id)
    {
        local::sync_model();
    }
    Ok(settings)
}

#[tauri::command]
pub fn get_providers() -> &'static [Provider] {
    providers::PROVIDERS
}

#[tauri::command]
pub async fn list_transcription_models(
    provider: String,
    base_url: String,
    api_key: String,
) -> Result<providers::TranscriptionModels, TranscribeError> {
    providers::list_transcription_models(&provider, &base_url, &api_key).await
}

/// Validate the selected service with half a second of silence.
#[tauri::command]
pub async fn test_provider(settings: Settings) -> Result<(), TranscribeError> {
    let request = Request::from_settings(&settings)?;
    if request.is_local() {
        return local::test(&settings).await;
    }
    let silence = audio::encode_wav(&[0.0; audio::SAMPLE_RATE as usize / 2]);
    providers::transcribe(&request, silence.into())
        .await
        .map(|_| ())
}

/// The speech models for this computer and where each stands; changes come
/// as `parler://local-models`.
#[tauri::command]
pub fn local_models(store: State<SettingsStore>) -> Vec<LocalModel> {
    local::models(&store.get())
}

/// Starts (or resumes) downloading a model, in the background.
#[tauri::command]
pub async fn download_local_model(id: String) -> Result<(), String> {
    local::download(&id).await
}

/// Stops a download; what came is kept to resume from.
#[tauri::command]
pub async fn cancel_local_model_download(id: String) {
    local::cancel(&id).await;
}

#[tauri::command]
pub async fn delete_local_model(id: String) -> Result<(), String> {
    local::delete(&id).await
}

/// Where the model runs (or will): the GPU or the processor, by name.
#[tauri::command]
pub async fn local_backend() -> Option<Backend> {
    local::backend().await
}

#[tauri::command]
pub async fn list_microphones() -> Vec<Microphone> {
    tauri::async_runtime::spawn_blocking(audio::list_microphones)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub fn get_history(history: State<History>) -> Vec<Entry> {
    history.entries()
}

#[tauri::command]
pub fn get_stats(history: State<History>) -> Stats {
    history.stats()
}

#[tauri::command]
pub fn delete_history_entry(app: AppHandle, id: u64) -> Result<(), String> {
    app.state::<History>()
        .remove(id)
        .map_err(|error| error.to_string())?;
    history::notify(&app);
    Ok(())
}

#[tauri::command]
pub fn clear_history(app: AppHandle) -> Result<(), String> {
    app.state::<History>()
        .clear()
        .map_err(|error| error.to_string())?;
    history::notify(&app);
    Ok(())
}

/// Async so it never runs on the main thread, which a paste in progress may
/// be waiting on while it holds the clipboard.
#[tauri::command]
pub async fn copy_text(app: AppHandle, text: String) -> Result<(), PasteError> {
    paste::copy(&app, &text)
}

#[tauri::command]
pub fn get_status(status: State<StatusState>) -> Status {
    status.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[tauri::command]
pub fn toggle_dictation(dictation: State<Dictation>) {
    dictation.send(Event::Toggle);
}

/// Sends an unsent dictation again: `id`, or the one that just failed.
#[tauri::command]
pub fn retry_dictation(dictation: State<Dictation>, id: Option<u64>) {
    dictation.send(Event::Retry(id));
}

/// The dictations that couldn't be sent, newest first.
#[tauri::command]
pub fn get_pending(dictation: State<Dictation>) -> Vec<Unsent> {
    dictation.unsent()
}

/// Deletes an unsent dictation, audio and all.
#[tauri::command]
pub fn delete_pending(dictation: State<Dictation>, id: u64) {
    dictation.send(Event::Discard(id));
}

/// The tray menu's words, in the interface language.
#[tauri::command]
pub fn set_tray_labels(app: AppHandle, labels: tray::Labels) {
    tray::set_labels(&app, labels);
}

/// While the window records a new shortcut, the current one must not start
/// a dictation.
#[tauri::command]
pub fn suspend_shortcut(store: State<SettingsStore>, app: AppHandle) {
    shortcut::unregister(&app, &store.get().shortcut);
}

#[tauri::command]
pub fn resume_shortcut(store: State<SettingsStore>, app: AppHandle) -> Result<(), String> {
    let accelerator = store.get().shortcut;
    if shortcut::is_registered(&app, &accelerator) {
        return Ok(());
    }
    shortcut::register(&app, &accelerator)
}

/// What macOS itself does when the fn (🌐) key is pressed, as set in System
/// Settings → Keyboard: 0 nothing, 1 change the input source, 2 show emoji,
/// 3 start Dictation; `None` when never changed (the system default, which
/// does something). Always `None` on other systems.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobeKey {
    action: Option<i64>,
}

#[tauri::command]
pub fn globe_key() -> GlobeKey {
    #[cfg(target_os = "macos")]
    let action = crate::modifier_key::globe_action();
    #[cfg(not(target_os = "macos"))]
    let action = None;
    GlobeKey { action }
}

/// Where updates stand.
#[tauri::command]
pub fn update_status(updates: State<Updates>) -> UpdateStatus {
    updates.status()
}

/// Checks for a newer Parler now, and says what came of it.
#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> UpdateStatus {
    updates::check(&app, true).await
}

/// Downloads and installs the update found, then restarts Parler.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), UpdateError> {
    updates::install(&app).await
}

/// Reveal the local log in the file manager.
#[tauri::command]
pub fn reveal_log(app: AppHandle) {
    let Ok(dir) = app.path().app_log_dir() else {
        return;
    };
    let path = dir.join(format!("{}.log", app.package_info().name));
    if let Err(e) = app.opener().reveal_item_in_dir(&path) {
        log::warn!("Could not show the log: {e}");
    }
}

/// Whether the system lets Parler use the microphone, checked again when
/// the window comes back to the front.
#[tauri::command]
pub fn microphone_access() -> MicrophoneAccess {
    audio::microphone_access()
}

/// The system's microphone privacy settings, where Parler is allowed to
/// listen. Linux has no such page.
#[tauri::command]
pub fn open_microphone_settings(app: AppHandle) {
    let url = if cfg!(target_os = "macos") {
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"
    } else if cfg!(target_os = "windows") {
        "ms-settings:privacy-microphone"
    } else {
        return;
    };
    if let Err(e) = app.opener().open_url(url, None::<&str>) {
        log::warn!("Could not open the microphone settings: {e}");
    }
}

#[tauri::command]
pub async fn open_accessibility_settings(app: AppHandle) {
    if !cfg!(target_os = "macos") {
        return;
    }
    // Asking puts Parler in the list, but macOS can suppress the prompt on repeat clicks.
    tauri_plugin_macos_permissions::request_accessibility_permission().await;
    if let Err(e) = app.opener().open_url(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
        None::<&str>,
    ) {
        log::warn!("Could not open the Accessibility settings: {e}");
    }
}

/// System Settings → Keyboard, where the 🌐 key's own action is chosen.
#[tauri::command]
pub fn open_keyboard_settings(app: AppHandle) {
    if let Err(e) = app.opener().open_url(
        "x-apple.systempreferences:com.apple.Keyboard-Settings.extension",
        None::<&str>,
    ) {
        log::warn!("Could not open the keyboard settings: {e}");
    }
}
