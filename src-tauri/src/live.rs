//! A recording keeps its samples for recovery while finished phrases travel to Magpie.

use crate::audio::{self, SAMPLE_RATE};
use crate::history::is_unspaced;
use crate::providers::{self, Request, TranscribeError};
use bytes::Bytes;
use std::time::Duration;
use tauri::async_runtime::{self, JoinHandle};
use tokio::sync::mpsc;

const SECOND: usize = SAMPLE_RATE as usize;
const MIN: usize = 60 * SECOND;
const MAX: usize = 90 * SECOND;
const PAUSE: usize = SECOND * 600 / 1000;
const LOOKBACK: usize = 10 * SECOND;

// Only look for a cut after a phrase. Continuous speech gets the quietest nearby window.
fn cut(samples: &[f32]) -> Option<usize> {
    if samples.len() < MIN {
        return None;
    }
    if samples.len() >= MAX {
        let (start, _) = (MAX - LOOKBACK..=MAX - PAUSE)
            .rev()
            .step_by(SECOND / 10)
            .map(|i| (i, audio::rms(&samples[i..i + PAUSE])))
            .min_by(|a, b| a.1.total_cmp(&b.1))?;
        return Some(start + PAUSE / 2);
    }
    let tail = samples.len() - PAUSE;
    (audio::rms(&samples[tail..]) < 0.005).then_some((tail + PAUSE / 2).max(MIN))
}

pub struct Live {
    sent: usize,
    input: Option<mpsc::Sender<Vec<f32>>>,
    worker: JoinHandle<Result<String, TranscribeError>>,
}

impl Live {
    pub fn new(request: Request) -> Self {
        let (input, receiver) = mpsc::channel(2);
        Self {
            sent: 0,
            input: Some(input),
            worker: async_runtime::spawn(transcribe(request, receiver)),
        }
    }

    // The microphone never waits on a full queue. The unsent tail stays in the recording.
    pub fn push(&mut self, recording: &[f32]) {
        let remaining = &recording[self.sent..];
        if remaining.len() < MIN {
            return;
        }
        let Some(permit) = self
            .input
            .as_ref()
            .and_then(|input| input.try_reserve().ok())
        else {
            return;
        };
        if let Some(n) = cut(remaining) {
            permit.send(remaining[..n].to_vec());
            self.sent += n;
        }
    }

    pub async fn finish(mut self, recording: &[f32]) -> Result<String, TranscribeError> {
        if let Some(input) = self.input.take() {
            let mut remaining = &recording[self.sent..];
            while !remaining.is_empty() {
                let n = if remaining.len() > MAX {
                    cut(remaining).unwrap_or(MAX)
                } else {
                    remaining.len()
                };
                if input.send(remaining[..n].to_vec()).await.is_err() {
                    break;
                }
                remaining = &remaining[n..];
            }
        }
        (&mut self.worker)
            .await
            .map_err(|_| TranscribeError::InvalidResponse {
                provider: "Magpie".into(),
            })?
    }
}

impl Drop for Live {
    fn drop(&mut self) {
        self.worker.abort();
    }
}

async fn transcribe(
    request: Request,
    mut input: mpsc::Receiver<Vec<f32>>,
) -> Result<String, TranscribeError> {
    let mut text = String::new();
    while let Some(samples) = input.recv().await {
        // A short final word after a pause matters. Only skip fully quiet segments.
        if !samples
            .chunks(audio::FRAME)
            .any(|frame| audio::rms(frame) > 0.006)
        {
            continue;
        }
        let wav = Bytes::from(audio::encode_wav(&samples));
        drop(samples);
        let part = providers::send_with_retry(&request, wav, Duration::from_millis(500)).await?;
        append(&mut text, &part);
    }
    Ok(text)
}

fn append(text: &mut String, part: &str) {
    if let (Some(last), Some(first)) = (text.chars().next_back(), part.chars().next()) {
        if part.starts_with("- ") || part.starts_with("1. ") || text.contains('\n') {
            text.push('\n');
        } else if !is_unspaced(last)
            && !is_unspaced(first)
            && !"。！？；，、：".contains(last)
            && !".,!?;:。！？；，、：".contains(first)
        {
            text.push(' ');
        }
    }
    text.push_str(part);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::{tests::one_shot_server, MAGPIE};
    use crate::settings::Settings;

    fn request(url: String) -> Request {
        let mut settings = Settings {
            magpie_base_url: url,
            ..Settings::default()
        };
        settings.api_keys.insert(MAGPIE.into(), "test".into());
        Request::from_settings(&settings).unwrap()
    }

    #[test]
    fn waits_for_a_pause_and_bounds_continuous_speech() {
        let mut audio = vec![0.0; 60 * SECOND];
        assert_eq!(cut(&audio[..audio.len() - 1]), None);
        assert_eq!(cut(&audio), Some(60 * SECOND));
        audio.fill(0.25);
        audio.extend(vec![0.0; PAUSE - audio::FRAME]);
        assert_eq!(cut(&audio), None);
        audio.extend([0.0; audio::FRAME]);
        assert_eq!(cut(&audio), Some(MIN + PAUSE / 2));
        audio.resize(90 * SECOND, 0.25);
        assert_eq!(cut(&audio[..audio.len() - 1]), None);
        audio[80 * SECOND..80 * SECOND + PAUSE].fill(0.01);
        assert_eq!(cut(&audio), Some(80 * SECOND + PAUSE / 2));
        audio[MAX - PAUSE..].fill(0.001);
        assert_eq!(cut(&audio), Some(MAX - PAUSE / 2));
    }

    #[test]
    fn joins_phrases_without_inserting_spaces_in_chinese() {
        let mut text = String::new();
        for phrase in ["早上好。", "明天", "见！", "One", "two", ".", "", "- Three"] {
            append(&mut text, phrase);
        }
        assert_eq!(text, "早上好。明天见！One two.\n- Three");
    }

    #[test]
    fn a_phrase_reaches_the_gateway_before_stop_and_silence_is_not_sent_twice() {
        let (url, server) = one_shot_server("200 OK", r#"{"text":"完成"}"#);
        let mut live = Live::new(request(url));
        let mut samples = vec![0.25; MIN];
        samples.extend(vec![0.0; PAUSE]);
        live.push(&samples);
        assert!(live.sent > MIN);
        let raw = server.join().unwrap();
        assert!(raw.to_ascii_lowercase().contains("content-encoding: gzip"));
        assert_eq!(
            async_runtime::block_on(live.finish(&samples)).unwrap(),
            "完成"
        );
    }

    #[test]
    fn a_refused_segment_fails_the_recording_without_resubmission() {
        let (url, server) = one_shot_server("429 Too Many Requests", "{}");
        let live = Live::new(request(url));
        let result = async_runtime::block_on(live.finish(&vec![0.25; 2 * MAX]));
        server.join().unwrap();
        assert!(matches!(result, Err(TranscribeError::RateLimited { .. })));
    }

    #[test]
    fn a_full_queue_leaves_the_unsent_samples_for_stop() {
        let samples: Vec<f32> = (0..(3 * MAX + 19))
            .map(|i| (i % 1009) as f32 / 1009.0)
            .collect();
        let (input, mut receiver) = mpsc::channel::<Vec<f32>>(1);
        let (release, wait) = tokio::sync::oneshot::channel();
        let expected = samples.clone();
        let worker = async_runtime::spawn(async move {
            wait.await.unwrap();
            let mut offset = 0;
            while let Some(chunk) = receiver.recv().await {
                assert!(chunk.len() <= MAX);
                assert_eq!(chunk, expected[offset..offset + chunk.len()]);
                offset += chunk.len();
            }
            assert_eq!(offset, expected.len());
            Ok(String::new())
        });
        let mut live = Live {
            sent: 0,
            input: Some(input),
            worker,
        };
        live.push(&samples[..MAX]);
        let sent = live.sent;
        assert!(sent > 0);
        live.push(&samples);
        assert_eq!(live.sent, sent);
        release.send(()).unwrap();
        async_runtime::block_on(live.finish(&samples)).unwrap();
    }

    #[test]
    fn a_short_final_word_is_sent() {
        let (url, server) = one_shot_server("200 OK", r#"{"text":"好"}"#);
        let live = Live::new(request(url));
        let mut tail = vec![0.0; PAUSE / 2];
        tail.extend(vec![0.2; SECOND / 8]);
        assert_eq!(async_runtime::block_on(live.finish(&tail)).unwrap(), "好");
        server.join().unwrap();
    }

    #[test]
    fn cancelling_drops_the_upload_and_queued_segments() {
        let (input, mut receiver) = mpsc::channel::<Vec<f32>>(1);
        let (started, ready) = std::sync::mpsc::channel();
        let (closed, done) = std::sync::mpsc::channel::<()>();
        let worker = async_runtime::spawn(async move {
            let _closed = closed;
            receiver.recv().await.unwrap();
            started.send(()).unwrap();
            std::future::pending().await
        });
        let mut live = Live {
            sent: 0,
            input: Some(input),
            worker,
        };
        let samples = vec![0.2; MAX * 2];
        live.push(&samples[..MAX]);
        ready.recv_timeout(Duration::from_secs(3)).unwrap();
        live.push(&samples);
        drop(live);
        assert_eq!(
            done.recv_timeout(Duration::from_secs(3)),
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected)
        );
    }
}
