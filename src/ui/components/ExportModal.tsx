import React, { useEffect, useRef, useState } from 'react';
import type { ExportFormat, ExportResult } from '../../shared/types';
import { formatBytes, type Strings } from '../i18n';

interface ExportModalProps {
  t: Strings;
  sessionTitle: string;
  canUpdateModelContext: boolean;
  onGenerate: (format: ExportFormat, saveToDisk: boolean) => Promise<ExportResult | null>;
  onOpenInPane: (fileUri: string) => Promise<boolean>;
  onAttachToChat: (result: ExportResult) => Promise<boolean>;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  t,
  sessionTitle,
  canUpdateModelContext,
  onGenerate,
  onOpenInPane,
  onAttachToChat,
  onClose,
}) => {
  const [format, setFormat] = useState<ExportFormat>('markdown');
  const [result, setResult] = useState<ExportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFeedback(null);
    onGenerate(format, false)
      .then((res) => {
        if (active) setResult(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [format, onGenerate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = async () => {
    if (!result) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(result.content);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
    }
    if (copied) setFeedback(t.exportCopied);
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      const saved = await onGenerate(format, true);
      if (saved) {
        setResult(saved);
        setFeedback(`${t.exportSaved}: ${saved.fileName}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOpenPane = async () => {
    if (!result?.fileUri) return;
    const ok = await onOpenInPane(result.fileUri);
    if (!ok && result.savedPath) {
      setFeedback(result.savedPath);
    }
  };

  const handleAttach = async () => {
    if (!result) return;
    const ok = await onAttachToChat(result);
    if (ok) setFeedback(t.exportAttached);
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t.exportTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-header" style={{ marginBottom: 8 }}>
          <div>
            <div className="card-title">{t.exportTitle}</div>
            <div className="muted" style={{ fontSize: 11 }}>{sessionTitle}</div>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label={t.exportClose}>
            ×
          </button>
        </div>

        <div className="toolbar" style={{ marginBottom: 8 }}>
          <div className="filter-chips">
            <button
              type="button"
              className={`btn ${format === 'markdown' ? 'btn-active' : ''}`}
              onClick={() => setFormat('markdown')}
            >
              Markdown (.md)
            </button>
            <button
              type="button"
              className={`btn ${format === 'json' ? 'btn-active' : ''}`}
              onClick={() => setFormat('json')}
            >
              JSON (.json)
            </button>
          </div>
          {result && (
            <span className="muted mono" style={{ marginLeft: 'auto', fontSize: 11 }}>
              {formatBytes(result.byteSize)}
            </span>
          )}
        </div>

        {loading && !result ? (
          <div className="skeleton" style={{ height: 220 }} />
        ) : (
          <textarea
            ref={textareaRef}
            className="export-preview"
            readOnly
            value={result?.content ?? t.exportGenerating}
            aria-label="Export preview"
          />
        )}

        {result?.truncated && (
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
            {t.exportTruncated}
          </div>
        )}

        {feedback && (
          <div className="export-feedback mono" role="status">
            {feedback}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => void handleCopy()} disabled={!result}>
            {t.exportCopy}
          </button>
          <button type="button" className="btn btn-active" onClick={() => void handleSave()} disabled={loading}>
            ⤓ {t.exportSave}
          </button>
          {result?.fileUri && (
            <button type="button" className="btn" onClick={() => void handleOpenPane()}>
              {t.exportOpenPane}
            </button>
          )}
          {canUpdateModelContext && (
            <button type="button" className="btn" onClick={() => void handleAttach()} disabled={!result}>
              + {t.exportAttach}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
