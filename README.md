# Parler for Magpie

Desktop dictation based on [Synapsr/Parler](https://github.com/Synapsr/Parler). Choose **Magpie**, enter the gateway URL ending in /v1 and the gateway key. The default model is **warp-voice/wispr**. Local models and other OpenAI-compatible providers are also available.

**Settings → Transcription → Transcribe while recording** sends audio in segments before you stop. This is opt-in. Each segment uses a Voice request. Cancelling stops further uploads. A failed dictation is kept locally for manual retry.

See [build instructions](docs/contributing.md). Use **Settings → About → Check for updates** for signed releases from this fork.

## Credits

Parler stands on [Handy](https://github.com/cjpais/Handy), the open-source dictation app by CJ Pais: microphone capture comes from its [`handy-recorder`](https://crates.io/crates/handy-recorder) crate, and the focus-safe overlay and keyboard-layout-aware paste are adapted from it. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE) © Synapsr
