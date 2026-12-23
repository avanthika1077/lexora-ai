import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, X } from 'lucide-react';
import type { ExtractedPage } from '../lib/types';

interface SourceViewerModalProps {
  open: boolean;
  onClose: () => void;
  documentTitle: string;
  pages: ExtractedPage[];
  initialPage?: number | null;
  highlightQuote?: string;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(text: string, quote?: string) {
  if (!quote || quote.trim().length < 6) {
    return <span className="whitespace-pre-wrap">{text}</span>;
  }

  // Try exact match first, then first 50 chars normalized snippet match
  const trimmed = quote.trim();
  const candidates = [trimmed];
  if (trimmed.length > 70) {
    candidates.push(trimmed.slice(0, 70).trim());
    candidates.push(trimmed.slice(0, 42).trim());
  }

  for (const cand of candidates) {
    if (cand.length < 6) continue;
    const regex = new RegExp(`(${escapeRegExp(cand).replace(/\s+/g, '\\s+')})`, 'i');
    const parts = text.split(regex);
    if (parts.length > 1) {
      return (
        <span className="whitespace-pre-wrap">
          {parts.map((part, i) =>
            i % 2 === 1 ? (
              <mark
                key={i}
                data-citation-hit="true"
                className="citation-highlight text-[#0F1D3A] font-medium"
              >
                {part}
              </mark>
            ) : (
              <span key={i}>{part}</span>
            ),
          )}
        </span>
      );
    }
  }

  // Fuzzy word-run fallback: highlight sentence containing most distinctive words
  const words = trimmed
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4)
    .slice(0, 8);
  if (words.length >= 2) {
    const paragraphs = text.split(/(\n{2,})/);
    let bestIdx = -1;
    let bestScore = 0;
    paragraphs.forEach((p, idx) => {
      if (/^\n+$/.test(p)) return;
      const lower = p.toLowerCase();
      const score = words.filter((w) => lower.includes(w)).length;
      if (score > bestScore && score >= Math.ceil(words.length * 0.5)) {
        bestScore = score;
        bestIdx = idx;
      }
    });
    if (bestIdx !== -1) {
      return (
        <span className="whitespace-pre-wrap">
          {paragraphs.map((p, idx) =>
            idx === bestIdx ? (
              <mark
                key={idx}
                data-citation-hit="true"
                className="citation-highlight text-[#0F1D3A]"
              >
                {p}
              </mark>
            ) : (
              <span key={idx}>{p}</span>
            ),
          )}
        </span>
      );
    }
  }

  return <span className="whitespace-pre-wrap">{text}</span>;
}

export function SourceViewerModal({
  open,
  onClose,
  documentTitle,
  pages,
  initialPage,
  highlightQuote,
}: SourceViewerModalProps) {
  const [activePage, setActivePage] = useState(1);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const validPage =
      initialPage && initialPage >= 1 && initialPage <= pages.length ? initialPage : 1;
    setActivePage(validPage);
  }, [open, initialPage, pages.length]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      const hit = contentRef.current?.querySelector('[data-citation-hit="true"]');
      if (hit) {
        hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [open, activePage, highlightQuote]);

  if (!open) return null;

  const currentPageObj = pages.find((p) => p.pageNumber === activePage) || pages[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0A1429]/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Document source viewer"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden panel-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#F6F4FF] text-[#6250D6] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#0F1D3A] truncate">{documentTitle}</h2>
              <p className="text-xs text-slate-500">
                Source Evidence Viewer · Page {activePage} of {pages.length || 1}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden">
              <button
                type="button"
                disabled={activePage <= 1}
                onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                className="p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-xs font-mono tabular-nums text-slate-700 border-x border-slate-200 py-2">
                {activePage} / {pages.length || 1}
              </span>
              <button
                type="button"
                disabled={activePage >= pages.length}
                onClick={() => setActivePage((p) => Math.min(pages.length, p + 1))}
                className="p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-[#0F1D3A] hover:bg-slate-100 cursor-pointer"
              aria-label="Close source viewer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {highlightQuote && (
          <div className="px-6 py-3 bg-[#F6F4FF] border-b border-[#DDD6FE]">
            <p className="text-xs font-medium text-[#4F3EC2] mb-0.5">Highlighted supporting excerpt</p>
            <p className="text-xs text-[#0F1D3A]/90 line-clamp-2 italic">“{highlightQuote}”</p>
          </div>
        )}

        <div ref={contentRef} className="flex-1 overflow-y-auto legal-scroll p-6 sm:p-8 bg-[#F8F9FC]">
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs max-w-3xl mx-auto text-sm leading-7 text-slate-800">
            {currentPageObj ? (
              renderHighlightedText(currentPageObj.text, highlightQuote)
            ) : (
              <p className="text-slate-500">No text available for this page.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
