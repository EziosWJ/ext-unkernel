// Dual-mode guest text editor: edits inline inside the FileBrowser side panel
// and can seamlessly expand into a wide xl ModalFrame via portal without losing
// draft state or re-reading the file.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import { MAX_TEXT_EDIT_BYTES, readTextFile, writeTextFile } from "../runtime/files";
import { ArrowUpIcon, MaximizeIcon, MinimizeIcon, RefreshCwIcon } from "./Icons";
import ModalFrame from "./ModalFrame";

export interface TextEditorPanelProps {
  vm: KernelHandle;
  filePath: string;
  fileName: string;
  onSaved(): void;
  onClose(): void;
}

export default function TextEditorPanel({
  vm,
  filePath,
  fileName,
  onSaved,
  onClose,
}: TextEditorPanelProps) {
  const { language, t } = useI18n();
  const [reloadSeq, setReloadSeq] = useState(0);
  const [savedText, setSavedText] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<"back" | "reload" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [expanded, setExpanded] = useState(false);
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

  useEffect(() => {
    if (!expanded) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [expanded]);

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

  const editorBody = (inModal: boolean) => (
    <section
      className={`text-editor-panel${inModal ? " is-expanded" : ""}`}
      aria-label={t("files.editor.label", { name: fileName })}
    >
      <div className="text-editor-head">
        <div className="text-editor-nav">
          {!inModal ? (
            <button
              type="button"
              className="btn btn-sm"
              autoFocus
              onClick={() => (dirty ? setConfirm("back") : onClose())}
            >
              <ArrowUpIcon size={13} className="icon-rotate-left" />
              <span>{t("files.editor.back")}</span>
            </button>
          ) : null}
          <span className="text-editor-path" title={filePath}>
            {inModal ? filePath : fileName}
          </span>
          {dirty ? <span className="tag tag-warn">{t("files.editor.unsaved")}</span> : null}
        </div>

        <div className="text-editor-controls">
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
              onClick={() => (dirty ? setConfirm("reload") : reload())}
              title={t("files.editor.reload")}
            >
              <RefreshCwIcon size={12} />
              <span>{t("files.editor.reload")}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!canSave}
              onClick={() => void save()}
            >
              <span>{t(saving ? "files.editor.saving" : "files.editor.save")}</span>
            </button>
            {!inModal ? (
              <button
                type="button"
                className="btn btn-sm btn-icon"
                aria-label={t("files.editor.expand")}
                title={t("files.editor.expand")}
                onClick={() => setExpanded(true)}
              >
                <MaximizeIcon size={13} />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {confirm ? (
        <div className="confirm-box">
          <p role="status">{t("files.editor.discardPrompt")}</p>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                if (confirm === "back") {
                  setExpanded(false);
                  onClose();
                } else {
                  reload();
                }
              }}
            >
              {t(confirm === "back" ? "files.editor.discardBack" : "files.editor.discardReload")}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              autoFocus
              onClick={() => setConfirm(null)}
            >
              {t("files.editor.keepEditing")}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      ) : null}
      {overLimit ? (
        <p className="dialog-error" role="alert">
          {t("files.editor.overLimit", { limit })}
        </p>
      ) : null}
      {loading ? (
        <p className="panel-note" role="status">
          {t("common.reading")}
        </p>
      ) : null}
      {saved ? (
        <p className="dialog-note is-good" role="status">
          {t("files.editor.saved")}
        </p>
      ) : null}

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

  if (expanded && typeof document !== "undefined") {
    return (
      <>
        <div className="panel-empty-state">
          <p className="panel-empty-desc">
            {t("files.editor.expandedPlaceholder", { name: fileName })}
          </p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setExpanded(false)}
          >
            <MinimizeIcon size={13} />
            <span>{t("files.editor.collapse")}</span>
          </button>
        </div>
        {createPortal(
          <ModalFrame
            id="modal-expanded-editor-title"
            title={fileName}
            subtitle={filePath}
            size="xl"
            className="modal-editor"
            headerActions={
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setExpanded(false)}
              >
                <MinimizeIcon size={13} />
                <span>{t("files.editor.collapse")}</span>
              </button>
            }
            onClose={() => setExpanded(false)}
          >
            {editorBody(true)}
          </ModalFrame>,
          document.body,
        )}
      </>
    );
  }

  return editorBody(false);
}
