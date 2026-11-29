import { useEffect, useMemo, useRef, useState } from "react";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import { MAX_TEXT_EDIT_BYTES, readTextFile, writeTextFile } from "../runtime/files";

export interface TextEditorPanelProps {
  vm: KernelHandle;
  filePath: string;
  fileName: string;
  onSaved(): void;
  onClose(): void;
}

export default function TextEditorPanel({ vm, filePath, fileName, onSaved, onClose }: TextEditorPanelProps) {
  const { language, t } = useI18n();
  const [reloadSeq, setReloadSeq] = useState(0);
  const [savedText, setSavedText] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<"back" | "reload" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const saveAbort = useRef<AbortController | null>(null);

  const dirty = savedText !== null && draft !== savedText;
  const bytes = useMemo(() => new TextEncoder().encode(draft).byteLength, [draft]);
  const overLimit = bytes > MAX_TEXT_EDIT_BYTES;
  const canSave = dirty && !loading && !saving && !overLimit && !confirm;
  const limit = MAX_TEXT_EDIT_BYTES / 1024;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setSaving(false);
    setSavedText(null);
    setDraft("");
    setConfirm(null);
    setError(null);
    setSaved(false);

    void readTextFile(vm, filePath, { signal })
      .then(({ text }) => {
        if (signal.aborted) return;
        setSavedText(text);
        setDraft(text);
      })
      .catch((cause: unknown) => {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
      saveAbort.current?.abort();
      saveAbort.current = null;
    };
  }, [vm, filePath, reloadSeq]);

  const reload = () => {
    setConfirm(null);
    setLoading(true);
    setReloadSeq((seq) => seq + 1);
  };

  const save = async () => {
    if (!canSave || saveAbort.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    saveAbort.current = controller;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await writeTextFile(vm, filePath, draft, { signal });
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      return;
    } finally {
      if (!signal.aborted) {
        saveAbort.current = null;
        setSaving(false);
      }
    }
    if (signal.aborted) return;
    setSavedText(draft);
    setSaved(true);
    setConfirm(null);
    onSaved();
  };

  return (
    <section className="text-editor-panel" aria-label={t("files.editor.label", { name: fileName })}>
      <div className="text-editor-toolbar">
        <button
          type="button"
          className="btn btn-sm"
          autoFocus
          onClick={() => dirty ? setConfirm("back") : onClose()}
        >
          {t("files.editor.back")}
        </button>
        <span className="text-editor-path">{filePath}</span>
        {dirty ? <span className="tag tag-warn">{t("files.editor.unsaved")}</span> : null}
        {savedText !== null ? (
          <span className={overLimit ? "text-editor-count is-over-limit" : "text-editor-count"}>
            {t("files.editor.bytes", { bytes: bytes.toLocaleString(language), limit })}
          </span>
        ) : null}
        <div className="button-row">
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading || saving}
            onClick={() => dirty ? setConfirm("reload") : reload()}
          >
            {t("files.editor.reload")}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-accent"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {t(saving ? "files.editor.saving" : "files.editor.save")}
          </button>
        </div>
      </div>

      {confirm ? (
        <div className="confirm-box">
          <p role="status">{t("files.editor.discardPrompt")}</p>
          <div className="button-row">
            <button type="button" className="btn btn-sm btn-danger" onClick={confirm === "back" ? onClose : reload}>
              {t(confirm === "back" ? "files.editor.discardBack" : "files.editor.discardReload")}
            </button>
            <button type="button" className="btn btn-sm" autoFocus onClick={() => setConfirm(null)}>
              {t("files.editor.keepEditing")}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="dialog-error" role="alert">{error}</p> : null}
      {overLimit ? <p className="dialog-error" role="alert">{t("files.editor.overLimit", { limit })}</p> : null}
      {loading ? <p role="status">{t("common.reading")}</p> : null}
      {saved ? <p className="dialog-note is-good" role="status">{t("files.editor.saved")}</p> : null}

      {!loading && savedText !== null ? (
        <textarea
          className="text-editor-textarea"
          aria-label={t("files.editor.label", { name: fileName })}
          aria-invalid={overLimit}
          spellCheck={false}
          value={draft}
          readOnly={saving || confirm !== null}
          onChange={(event) => {
            setDraft(event.target.value);
            setSaved(false);
          }}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
              event.preventDefault();
              void save();
            }
          }}
        />
      ) : null}
    </section>
  );
}
