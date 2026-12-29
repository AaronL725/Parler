import { afterEach, expect, it, vi } from "vitest";
import { api, type Settings } from "./api";
import { settingsUpdater } from "./settings";

const initial: Settings = {
  onboarded: true,
  provider: "magpie",
  models: { magpie: "warp-voice/wispr", custom: "whisper-1" },
  apiKeys: { magpie: "saved" },
  magpieBaseUrl: "https://magpie.example.com/v1",
  customBaseUrl: "http://localhost:8000/v1",
  liveDictation: false,
  language: "auto",
  vocabulary: "",
  shortcut: "Fn",
  shortcutMode: "smart",
  microphone: null,
  output: "paste",
  sounds: true,
  muteAudio: false,
  uiLanguage: "en",
  theme: "system",
};

afterEach(() => vi.restoreAllMocks());

it("bases each change on the last successful save", async () => {
  const publish = vi.fn();
  const save = vi.spyOn(api, "saveSettings")
    .mockRejectedValueOnce("disk full")
    .mockRejectedValueOnce("disk full")
    .mockImplementation(async (settings) => settings);
  const update = settingsUpdater(initial, publish);
  const results = await Promise.all([
    update({ models: { magpie: "first" } }),
    update({ models: { magpie: "second" } }),
    update({ sounds: false }),
  ]);
  expect(results).toEqual(["disk full", "disk full", null]);
  expect(save).toHaveBeenLastCalledWith({ ...initial, sounds: false });
  expect(publish).toHaveBeenCalledExactlyOnceWith({ ...initial, sounds: false });
});

it("waits for an in-flight write and merges changes per provider", async () => {
  let finish!: (settings: Settings) => void;
  const first = new Promise<Settings>((resolve) => { finish = resolve; });
  const save = vi.spyOn(api, "saveSettings")
    .mockReturnValueOnce(first)
    .mockImplementation(async (settings) => settings);
  const publish = vi.fn();
  const update = settingsUpdater(initial, publish);
  const model = update({ models: { magpie: "new" } });
  const key = update({ apiKeys: { custom: "custom-key" } });
  await Promise.resolve();
  expect(save).toHaveBeenCalledTimes(1);
  expect(publish).not.toHaveBeenCalled();
  finish(save.mock.calls[0][0]);
  await Promise.all([model, key]);
  expect(publish).toHaveBeenLastCalledWith({
    ...initial,
    models: { magpie: "new", custom: "whisper-1" },
    apiKeys: { magpie: "saved", custom: "custom-key" },
  });
});
