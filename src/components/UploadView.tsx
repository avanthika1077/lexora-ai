import { useCallback, useEffect, useRef, useState } from 'react';
import {
  UploadCloud,
  FileText,
  X,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Eye,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  analyzeDocumentWithAI,
  extractUploadedDocument,
  verifyDocumentWithAI,
} from '../lib/api';
import {
  createAgreementWithPages,
  saveAgreementAnalysis,
  saveDeadline,
  updateAgreementAnalysisStatus,
} from '../lib/db';
import type { AgreementRecord, ExtractedPage, VerificationDetails } from '../lib/types';
import { formatFileSize } from '../lib/validation';

interface UploadQueueItem {
  localId: string;
  file: File;
  previewUrl: string | null;
  status: 'ready' | 'extracting' | 'verifying' | 'verified' | 'error';
  errorMessage?: string;
  agreementId?: string;
  pageCount?: number;
  extractionMethod?: 'pdf-text' | 'docx' | 'txt' | 'gemini-ocr';
  extractionNotes?: string | null;
  pages?: ExtractedPage[];
  verification?: VerificationDetails;
}

interface UploadViewProps {
  ownerId: string;
  onAgreementReady: (agreement: AgreementRecord, openAnalysis: boolean) => void;
  onRefreshData: () => Promise<void>;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXT = ['.pdf', '.docx', '.txt', '.jpg', '.jpeg', '.png'];

export function UploadView({
  ownerId,
  onAgreementReady,
  onRefreshData,
  onNotify,
}: UploadViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      queue.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const incoming = Array.from(files);
      const valid: UploadQueueItem[] = [];

      for (const file of incoming) {
        const lower = file.name.toLowerCase();
        const hasAllowedExt = ALLOWED_EXT.some((ext) => lower.endsWith(ext));
        if (!hasAllowedExt) {
          onNotify(
            'error',
            'Unsupported file format',
            `${file.name}: Upload PDF, DOCX, TXT, JPG, or PNG files only.`,
          );
          continue;
        }
        if (file.size === 0) {
          onNotify('error', 'Empty file', `${file.name} appears to be empty.`);
          continue;
        }
        if (file.size > MAX_BYTES) {
          onNotify('error', 'File too large', `${file.name} exceeds the 15 MB limit.`);
          continue;
        }
        const isPreviewable = file.type.startsWith('image/') || file.type === 'application/pdf';
        valid.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl: isPreviewable ? URL.createObjectURL(file) : null,
          status: 'ready',
        });
      }

      if (valid.length > 0) {
        setQueue((prev) => [...valid, ...prev]);
        setActiveId(valid[0].localId);
      }
    },
    [onNotify],
  );

  const removeItem = (localId: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((i) => i.localId !== localId);
      if (activeId === localId) setActiveId(next[0]?.localId ?? null);
      return next;
    });
  };

  const processItem = async (localId: string) => {
    const item = queue.find((i) => i.localId === localId);
    if (!item) return;

    setQueue((prev) =>
      prev.map((i) =>
        i.localId === localId ? { ...i, status: 'extracting', errorMessage: undefined } : i,
      ),
    );

    try {
      const extracted = await extractUploadedDocument(item.file);

      setQueue((prev) =>
        prev.map((i) =>
          i.localId === localId
            ? {
                ...i,
                status: 'verifying',
                pages: extracted.pages,
                pageCount: extracted.pageCount,
                extractionMethod: extracted.extractionMethod,
                extractionNotes: extracted.notes,
              }
            : i,
        ),
      );

      const verification = await verifyDocumentWithAI(extracted.fileName, extracted.pages);

      // Persist agreement + extracted pages + verification in Firestore
      const agreementId = await createAgreementWithPages({
        ownerId,
        fileName: extracted.fileName,
        fileType: extracted.fileType,
        fileSize: extracted.fileSize,
        pageCount: extracted.pageCount,
        extractionMethod: extracted.extractionMethod,
        pages: extracted.pages,
        verification,
      });

      setQueue((prev) =>
        prev.map((i) =>
          i.localId === localId
            ? {
                ...i,
                status: 'verified',
                agreementId,
                verification,
              }
            : i,
        ),
      );

      await onRefreshData();

      if (verification.status === 'GREEN') {
        onNotify('success', 'Document verified', 'Appears to be a legal agreement and is ready for analysis.');
      } else if (verification.status === 'YELLOW') {
        onNotify('warning', 'Additional verification recommended', 'You may review details or proceed cautiously.');
      } else {
        onNotify('error', 'Verification failed', 'This file does not appear to be a legal agreement.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Processing failed.';
      setQueue((prev) =>
        prev.map((i) =>
          i.localId === localId ? { ...i, status: 'error', errorMessage: msg } : i,
        ),
      );
      onNotify('error', 'Upload processing failed', msg);
    }
  };

  const handleProceedToAnalysis = async (item: UploadQueueItem) => {
    if (!item.agreementId || !item.pages || !item.extractionMethod) return;
    setAnalyzingId(item.localId);

    try {
      await updateAgreementAnalysisStatus(item.agreementId, 'PROCESSING');
      const analysis = await analyzeDocumentWithAI(
        item.file.name,
        item.extractionMethod,
        item.pages,
      );

      await saveAgreementAnalysis(ownerId, item.agreementId, analysis);

      const expiryEntry = analysis.importantDates?.find((d) => d.category === 'end');
      await updateAgreementAnalysisStatus(
        item.agreementId,
        'COMPLETED',
        expiryEntry?.date || undefined,
      );

      // Automatically register extracted important dates in Deadline Tracker
      const docTitle = item.verification?.agreementTitle || item.file.name;
      for (const dt of (analysis.importantDates || []).slice(0, 12)) {
        if (!dt.date || !dt.title) continue;
        await saveDeadline({
          ownerId,
          agreementId: item.agreementId,
          agreementTitle: docTitle,
          title: dt.title,
          date: dt.date,
          category: dt.category || 'custom',
          description: dt.description || '',
          sourceRef: dt.sourceRef || '',
          reminderEnabled: dt.category === 'end' || dt.category === 'renewal' || dt.category === 'payment',
          reminderDaysBefore: dt.category === 'renewal' ? 30 : 7,
          reminderNote: 'Auto-extracted from agreement analysis',
        });
      }

      await onRefreshData();
      onNotify('success', 'Analysis completed', 'Your clauses, blind spots, and deadlines are ready.');

      onAgreementReady(
        {
          id: item.agreementId,
          ownerId,
          fileName: item.file.name,
          fileType: item.file.type || 'document',
          fileSize: item.file.size,
          pageCount: item.pageCount || item.pages.length,
          extractionMethod: item.extractionMethod,
          verificationStatus: item.verification?.status || 'GREEN',
          analysisStatus: 'COMPLETED',
          documentType: item.verification?.documentType,
          agreementTitle: docTitle,
          expiryDate: expiryEntry?.date,
          verificationSummary: item.verification?.reason,
          verificationDetails: item.verification,
        },
        true,
      );
    } catch (err) {
      await updateAgreementAnalysisStatus(item.agreementId, 'FAILED').catch(() => {});
      const msg = err instanceof Error ? err.message : 'Legal analysis failed.';
      onNotify('error', 'Analysis failed', msg);
    } finally {
      setAnalyzingId(null);
    }
  };

  const activeItem = queue.find((i) => i.localId === activeId) || queue[0] || null;

  return (
    <div className="space-y-6 panel-enter">
      {/* Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
        }}
        className={`rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center transition-colors ${
          dragging
            ? 'border-[#6250D6] bg-[#F6F4FF]'
            : 'border-slate-300 bg-white hover:border-[#7C6AE6]'
        }`}
      >
        <div className="w-12 h-12 rounded-xl bg-[#F6F4FF] text-[#6250D6] flex items-center justify-center mx-auto mb-4">
          <UploadCloud className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-semibold text-[#0F1D3A]">
          Drag and drop legal agreements here
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
          Supports PDF, scanned PDF, DOCX, TXT, JPG, and PNG (up to 15 MB each). Multiple documents
          supported.
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.jpg,.jpeg,.png"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F1D3A] text-white text-sm font-medium hover:bg-[#18294F] transition-colors cursor-pointer"
        >
          Browse Files
        </button>
      </div>

      {/* Queue + Active Verification Panel */}
      {queue.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* File Queue */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F1D3A]">
                Uploaded Queue ({queue.length})
              </h3>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="text-xs font-medium text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer"
              >
                Add more
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {queue.map((item) => (
                <div
                  key={item.localId}
                  onClick={() => setActiveId(item.localId)}
                  className={`p-4 cursor-pointer transition-colors ${
                    activeItem?.localId === item.localId ? 'bg-[#F6F4FF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[#6250D6] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0F1D3A] truncate">
                          {item.file.name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {formatFileSize(item.file.size)} ·{' '}
                          {item.status === 'ready'
                            ? 'Ready to verify'
                            : item.status === 'extracting'
                              ? 'Extracting text...'
                              : item.status === 'verifying'
                                ? 'AI verifying...'
                                : item.status === 'verified'
                                  ? `Status: ${item.verification?.status}`
                                  : 'Error'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeItem(item.localId);
                      }}
                      className="text-slate-400 hover:text-red-600 p-1 cursor-pointer shrink-0"
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Active Item Details & Verification Screen */}
          {activeItem && (
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-[#0F1D3A] truncate">
                    {activeItem.file.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {formatFileSize(activeItem.file.size)}
                    {activeItem.pageCount ? ` · ${activeItem.pageCount} pages extracted` : ''}
                    {activeItem.extractionMethod ? ` · via ${activeItem.extractionMethod}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {activeItem.previewUrl && (
                    <button
                      type="button"
                      onClick={() => setPreviewOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-[#0F1D3A] hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {previewOpen ? 'Hide Preview' : 'Preview'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      removeItem(activeItem.localId);
                      inputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Replace
                  </button>
                </div>
              </div>

              {previewOpen && activeItem.previewUrl && (
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                  {activeItem.file.type.startsWith('image/') ? (
                    <img
                      src={activeItem.previewUrl}
                      alt={activeItem.file.name}
                      className="max-h-96 mx-auto object-contain p-2"
                    />
                  ) : (
                    <iframe
                      src={activeItem.previewUrl}
                      title="PDF Preview"
                      className="w-full h-96 bg-white"
                    />
                  )}
                </div>
              )}

              {activeItem.extractionNotes && (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  {activeItem.extractionNotes}
                </p>
              )}

              {activeItem.status === 'ready' && (
                <div className="py-4">
                  <p className="text-sm text-slate-600 leading-relaxed mb-4">
                    Step 1 extracts readable text (using OCR automatically for scanned PDFs and
                    images). Step 2 asks Gemini AI to verify whether this document appears to be a
                    legal agreement before running full analysis.
                  </p>
                  <button
                    type="button"
                    onClick={() => processItem(activeItem.localId)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] transition-colors cursor-pointer"
                  >
                    Extract &amp; Verify Document
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {(activeItem.status === 'extracting' || activeItem.status === 'verifying') && (
                <div className="py-10 text-center">
                  <Loader2 className="w-8 h-8 text-[#6250D6] animate-spin mx-auto mb-3" />
                  <p className="text-sm font-semibold text-[#0F1D3A]">
                    {activeItem.status === 'extracting'
                      ? 'Extracting readable document content...'
                      : 'Running AI legal document verification...'}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {activeItem.status === 'extracting'
                      ? 'Scanned PDFs and images are processed using multimodal OCR.'
                      : 'Checking document structure, parties, dates, and readability.'}
                  </p>
                </div>
              )}

              {activeItem.status === 'error' && (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-red-900">Processing failed</p>
                      <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                        {activeItem.errorMessage}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => processItem(activeItem.localId)}
                    className="px-4 py-2 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
                  >
                    Retry Verification
                  </button>
                </div>
              )}

              {/* Verification Result Screen */}
              {activeItem.status === 'verified' && activeItem.verification && (
                <div className="space-y-4">
                  <div
                    className={`p-5 rounded-xl border flex items-start gap-3.5 ${
                      activeItem.verification.status === 'GREEN'
                        ? 'bg-emerald-50 border-emerald-200'
                        : activeItem.verification.status === 'YELLOW'
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-red-50 border-red-200'
                    }`}
                  >
                    {activeItem.verification.status === 'GREEN' ? (
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                    ) : activeItem.verification.status === 'YELLOW' ? (
                      <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-[#0F1D3A]">
                        {activeItem.verification.status === 'GREEN'
                          ? 'GREEN — Appears to be a legal agreement and is ready for analysis'
                          : activeItem.verification.status === 'YELLOW'
                            ? 'YELLOW — Possibly a legal document; additional verification recommended'
                            : 'RED — Does not appear to be a legal agreement or cannot be reliably processed'}
                      </p>
                      <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">
                        {activeItem.verification.reason}
                      </p>
                    </div>
                  </div>

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-[#F8F9FC] border border-slate-200 rounded-xl p-4">
                    <div>
                      <dt className="text-xs text-slate-500">Agreement Title</dt>
                      <dd className="font-medium text-[#0F1D3A] mt-0.5">
                        {activeItem.verification.agreementTitle || 'Not clearly identified'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Document Type</dt>
                      <dd className="font-medium text-[#0F1D3A] mt-0.5">
                        {activeItem.verification.documentType || 'Uncertain'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Parties Identified</dt>
                      <dd className="font-medium text-[#0F1D3A] mt-0.5">
                        {activeItem.verification.parties?.length
                          ? activeItem.verification.parties.join(', ')
                          : 'None clearly found'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Important Dates Found</dt>
                      <dd className="font-medium text-[#0F1D3A] mt-0.5">
                        {activeItem.verification.importantDates?.length
                          ? activeItem.verification.importantDates.join(', ')
                          : 'None clearly found'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Readable Content</dt>
                      <dd className="font-medium text-[#0F1D3A] mt-0.5">
                        {activeItem.verification.readableContentAvailable ? 'Yes' : 'Limited / Unclear'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Evidence Sufficiency</dt>
                      <dd className="font-medium text-[#0F1D3A] mt-0.5">
                        {activeItem.verification.insufficientEvidence
                          ? 'Insufficient evidence'
                          : 'Sufficient for review'}
                      </dd>
                    </div>
                  </dl>

                  {activeItem.verification.missingOrIncompleteInfo?.length > 0 && (
                    <div className="border border-slate-200 rounded-xl p-4">
                      <p className="text-xs font-semibold text-[#0F1D3A] mb-2">
                        Missing or Incomplete Information Noted
                      </p>
                      <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                        {activeItem.verification.missingOrIncompleteInfo.map((info, i) => (
                          <li key={i}>{info}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-xs text-slate-500 italic leading-relaxed">
                    {activeItem.verification.disclaimer}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    {activeItem.verification.status !== 'RED' && (
                      <button
                        type="button"
                        disabled={analyzingId === activeItem.localId}
                        onClick={() => handleProceedToAnalysis(activeItem)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {analyzingId === activeItem.localId ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Analysing agreement...
                          </>
                        ) : (
                          <>
                            Proceed to Legal Analysis
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-medium text-[#0F1D3A] hover:bg-slate-50 cursor-pointer"
                    >
                      Upload Another Document
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
