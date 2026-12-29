import { useEffect, useState } from "react";
import { useT } from "../i18n/context";
import { api, type TranscribeError, type TranscriptionModels } from "../lib/api";
import { describeProblem } from "../lib/problems";
import { Banner, Button, Field, Input, Select } from "../ui";
import type { useProviderForm } from "./useProviderForm";

export function TranscriptionModel({ form }: { form: ReturnType<typeof useProviderForm> }) {
  const { t } = useT();
  const [manual, setManual] = useState(false);
  const [models, setModels] = useState<TranscriptionModels | null>(null);
  const [error, setError] = useState<TranscribeError | null>(null);
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const { canDetect, baseUrl, key } = form;
  const provider = form.provider!.id;

  useEffect(() => {
    setModels(null);
    setError(null);
    setLoading(canDetect);
    if (!canDetect) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const result = await api.listTranscriptionModels(provider, baseUrl, key);
        if (current) setModels(result);
      } catch (error) {
        if (current) setError(error as TranscribeError);
      } finally {
        if (current) setLoading(false);
      }
    }, 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [provider, baseUrl, key, canDetect, refresh]);

  const listed = models?.listed ?? [];
  const selected = form.model.trim() || form.provider!.defaultModel;
  const unlisted = new Set<string>();
  if (models?.suggested) unlisted.add(models.suggested);
  if (!listed.includes(selected)) unlisted.add(selected);
  const problem = error && describeProblem({ kind: "transcription", error }, t("providers.customName"));
  const label = t("settings.transcription.model");

  return (
    <Field label={label}>
      <div className="flex gap-2">
        <Select
          aria-label={label}
          className="min-w-0 flex-1 [&_select]:h-11 [&_select]:truncate [&_select]:font-mono [&_select]:text-[13px]"
          value={manual ? "" : selected}
          disabled={form.check.state === "checking"}
          onChange={(e) => {
            const id = e.target.value;
            setManual(!id);
            if (id) void form.chooseModel(id);
          }}
        >
          {listed.map((id) => <option key={id} value={id}>{id}</option>)}
          {[...unlisted].map((id) => (
            <option key={id} value={id}>
              {models ? t("settings.transcription.unlisted", { id }) : id}
            </option>
          ))}
          <option value="">{t("settings.transcription.enterModel")}</option>
        </Select>
        <Button className="h-11" onClick={() => setRefresh((count) => count + 1)} busy={loading} disabled={!canDetect}>
          {t("settings.transcription.detect")}
        </Button>
      </div>
      {manual && (
        <Input
          autoFocus
          aria-label={t("settings.transcription.enterModel")}
          value={form.model}
          onChange={(e) => form.setModel(e.target.value)}
          onBlur={() => form.save()}
          placeholder={form.provider!.defaultModel}
          className="font-mono text-[13px]"
        />
      )}
      {problem && <Banner tone="error">{t(problem.key, problem.params)}</Banner>}
      {models && (
        <span role="status" className="text-[12.5px] text-text-3">
          {t("settings.transcription.modelCount", { count: listed.length })}
        </span>
      )}
    </Field>
  );
}
