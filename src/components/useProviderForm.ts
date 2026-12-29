import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n/context";
import { api, MAGPIE, modelFor, type Settings, type TranscribeError } from "../lib/api";
import { describeProblem } from "../lib/problems";
import { useParler } from "../state";

export type Check =
  | { state: "idle" | "checking" | "ok" }
  | { state: "failed"; message: string };

function sameOrigin(previous: string, next: string) {
  try {
    return new URL(previous).origin === new URL(next).origin;
  } catch {
    return false;
  }
}

type Draft = { key?: string; model?: string; baseUrl?: string };

export function useProviderForm() {
  const { t } = useT();
  const { settings, provider, update } = useParler();
  const id = settings.provider;
  const urlField = id === MAGPIE ? "magpieBaseUrl" : "customBaseUrl";
  const savedKey = settings.apiKeys[id] ?? "";
  const savedUrl = settings[urlField];
  const savedModel = provider ? modelFor(settings, provider) : "";
  const [draft, setDraft] = useState<Draft>({});
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const revision = useRef(0);
  const writing = useRef<Promise<boolean> | null>(null);
  const { key = savedKey, model = savedModel, baseUrl = savedUrl } = draft;
  const incomplete = (provider?.requiresApiKey && !key.trim()) ||
    ((id === MAGPIE || id === "custom") && !baseUrl.trim());

  useEffect(() => () => { revision.current += 1; }, [id]);

  function edit(fields: Draft) {
    revision.current += 1;
    writing.current = null;
    setDraft(fields);
    setCheck({ state: "idle" });
  }

  function save(fields = draft) {
    if (writing.current) return writing.current;
    const current = revision.current;
    const patch: Partial<Settings> = {};
    if (fields.baseUrl !== undefined) {
      const url = fields.baseUrl.trim();
      patch[urlField] = url;
      if (savedUrl && savedUrl !== url && !sameOrigin(savedUrl, url)) patch.apiKeys = { [id]: "" };
    }
    if (fields.key !== undefined) patch.apiKeys = { [id]: fields.key.trim() };
    if (fields.model !== undefined) patch.models = { [id]: fields.model.trim() };
    if (!Object.keys(patch).length) return Promise.resolve(true);
    writing.current = update(patch).then((error) => {
      if (current !== revision.current) return false;
      writing.current = null;
      setDraft({});
      if (error) setCheck({ state: "failed", message: t("settings.saveFailed", { error }) });
      return !error;
    });
    return writing.current;
  }

  async function verify(fields = draft) {
    const current = revision.current;
    setCheck({ state: "checking" });
    if (!(await save(fields)) || current !== revision.current) return false;
    try {
      const saved = await api.getSettings();
      if (current !== revision.current || saved.provider !== id) return false;
      await api.testProvider(saved);
      if (current !== revision.current) return false;
      setCheck({ state: "ok" });
      return true;
    } catch (error) {
      if (current !== revision.current) return false;
      const text = describeProblem(
        { kind: "transcription", error: error as TranscribeError },
        t("providers.customName"),
      );
      setCheck({ state: "failed", message: t(text.key, text.params) });
      return false;
    }
  }

  return {
    provider,
    key,
    setKey: (key: string) => edit({ key }),
    model,
    setModel: (model: string) => edit({ model }),
    chooseModel(model: string) {
      edit({ model });
      return save({ model });
    },
    baseUrl,
    setBaseUrl: (baseUrl: string) => edit({ baseUrl }),
    check,
    save: () => save(),
    verify,
    incomplete,
    canDetect: !incomplete && key === savedKey && baseUrl === savedUrl,
  };
}
