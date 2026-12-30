/*! Adapted from arsinghin/contract-lens · MIT © 2025-2026 AR Singh · see /lens-license.txt */
import {
  X,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Bookmark,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function EvidenceViewerModal({
  evidence,
  interpretation,
  title,
  onClose,
  onReview,
}) {
  const modalRef = useRef(null);
  const [full, setFull] = useState(false);
  const marked = useRef(null);
  useEffect(() => {
    const modal = modalRef.current;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    marked.current?.scrollIntoView({ block: full ? "center" : "nearest" });
  }, [full, evidence]);
  const isVerified = evidence.verified;
  const text = full ? evidence.document : evidence.context;
  const offset = full ? 0 : evidence.offset;
  const start = evidence.startOffset - offset;
  const end = evidence.endOffset - offset;
  return (
    <dialog
      ref={modalRef}
      id="modal-evidence-viewer-card"
      onCancel={onClose}
      aria-labelledby="modal-evidence-title"
      className="m-auto w-[94vw] max-w-3xl rounded-xl bg-white shadow-xl max-h-[90dvh] overflow-auto"
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-md bg-stone-900 text-amber-400 flex items-center justify-center">
            <Bookmark className="w-4 h-4" />
          </div>
          <div>
            <h3
              id="modal-evidence-title"
              className="text-sm font-semibold text-stone-900"
            >
              {title || "Supporting Document Evidence"}
            </h3>
            <p className="text-xs text-stone-500">
              {evidence.sectionLabel || "Identified Section"} ·{" "}
              {evidence.pageLabel}
            </p>
          </div>
        </div>
        <button
          id="btn-close-evidence-modal-x"
          type="button"
          aria-label="Close evidence viewer"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }}
          className="p-1.5 rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Content Body */}
      <div className="p-6 space-y-5 max-h-[62dvh] overflow-y-auto">
        {/* Verification Status */}
        <div
          className={`flex items-center gap-2 text-xs px-3 py-2 rounded-lg border ${
            isVerified
              ? "bg-emerald-50 text-emerald-900 border-emerald-200"
              : "bg-amber-50 text-amber-900 border-amber-200"
          }`}
        >
          {isVerified ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          )}
          <span>
            {isVerified
              ? `${evidence.exact ? "Evidence" : "Section"} located at characters ${evidence.startOffset}–${evidence.endOffset}`
              : "Source location unavailable · check the original"}
          </span>
        </div>

        {/* Document Source Text */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold tracking-wider uppercase text-stone-500">
              {full ? "FULL DOCUMENT" : "SOURCE EXCERPT"}
            </span>
            <span className="text-xs text-stone-400 font-mono">
              {evidence.pageLabel}
            </span>
          </div>
          <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 text-stone-800 font-serif text-sm leading-relaxed whitespace-pre-wrap selection:bg-amber-100">
            {isVerified && evidence.exact ? (
              <>
                {text.slice(0, start)}
                <mark ref={marked}>{text.slice(start, end)}</mark>
                {text.slice(end)}
              </>
            ) : full ? (
              <>
                {text.slice(0, start)}
                <span ref={marked} className="border-l-4 border-teal-600 pl-2">
                  {text.slice(start, end)}
                </span>
                {text.slice(end)}
              </>
            ) : (
              text
            )}
          </div>
        </div>

        {/* AI Interpretation (Clearly separated) */}
        {interpretation && (
          <div className="pt-2 border-t border-stone-100">
            <div className="mb-2">
              <span className="text-xs font-bold tracking-wider uppercase text-amber-800">
                REVIEW CONTEXT
              </span>
            </div>
            <div className="p-3.5 rounded-lg bg-amber-50/50 border border-amber-200/70 text-stone-700 text-xs leading-relaxed">
              {interpretation}
            </div>
          </div>
        )}

        <div className="flex gap-3 flex-wrap text-xs">
          {isVerified && (
            <button
              className="inline-flex items-center gap-1 text-teal-800 font-semibold"
              onClick={() => setFull(!full)}
            >
              <FileText className="size-4" />
              {full ? "Show excerpt" : "View in full document"}
            </button>
          )}
          {evidence.links.map((link) => (
            <button
              className="text-teal-800 font-semibold"
              key={link.index}
              onClick={() => onReview(link.index)}
            >
              Review {link.title} →
            </button>
          ))}
        </div>
      </div>
      <div className="px-6 py-3 border-t border-stone-200 bg-stone-50 flex items-center justify-between">
        <p className="text-xs text-stone-500 break-all">{evidence.name}</p>
        <button
          className="px-4 py-2 rounded bg-stone-900 text-white text-sm"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
