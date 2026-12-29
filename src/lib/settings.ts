import { api, type Settings } from "./api";

export function settingsUpdater(initial: Settings, publish: (saved: Settings) => void) {
  let saved = Promise.resolve(initial);
  return (patch: Partial<Settings>) => {
    const previous = saved;
    const write = previous.then((current) => api.saveSettings({
      ...current,
      ...patch,
      apiKeys: { ...current.apiKeys, ...patch.apiKeys },
      models: { ...current.models, ...patch.models },
    }));
    saved = write.catch(() => previous);
    return write.then((settings) => {
      publish(settings);
      return null;
    }, String);
  };
}
