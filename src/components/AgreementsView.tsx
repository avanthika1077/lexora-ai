import { useState } from 'react';
import {
  FileText,
  Search,
  Trash2,
  MessageSquareText,
  Eye,
  Upload,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import type { AgreementRecord, AppRoute } from '../lib/types';
import { formatFirestoreDate, formatFileSize } from '../lib/validation';
import { deleteAgreementCascade } from '../lib/db';

interface AgreementsViewProps {
  ownerId: string;
  agreements: AgreementRecord[];
  loading: boolean;
  onNavigate: (route: AppRoute) => void;
  onViewAnalysis: (agreement: AgreementRecord) => void;
  onContinueChat: (agreement: AgreementRecord) => void;
  onRefreshData: () => Promise<void>;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function AgreementsView({
  ownerId,
  agreements,
  loading,
  onNavigate,
  onViewAnalysis,
  onContinueChat,
  onRefreshData,
  onNotify,
}: AgreementsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'COMPLETED' | 'GREEN' | 'YELLOW' | 'RED'>('ALL');
  const [confirmDelete, setConfirmDelete] = useState<AgreementRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = agreements.filter((a) => {
    const q = search.trim().toLowerCase();
    const matchText =
      !q ||
      (a.agreementTitle || '').toLowerCase().includes(q) ||
      a.fileName.toLowerCase().includes(q) ||
      (a.documentType || '').toLowerCase().includes(q);
    if (!matchText) return false;
    if (filter === 'COMPLETED') return a.analysisStatus === 'COMPLETED';
    if (filter === 'GREEN' || filter === 'YELLOW' || filter === 'RED') {
      return a.verificationStatus === filter;
    }
    return true;
  });

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await deleteAgreementCascade(ownerId, confirmDelete.id);
      await onRefreshData();
      onNotify(
        'success',
        'Document deleted',
        `"${confirmDelete.agreementTitle || confirmDelete.fileName}" and its related pages and deadlines were removed.`,
      );
      setConfirmDelete(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete document.';
      onNotify('error', 'Delete failed', msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 panel-enter">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by agreement title, file name, or type..."
            className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-white border border-slate-200 text-sm text-[#0F1D3A] focus:outline-none focus:ring-2 focus:ring-[#6250D6]/20 focus:border-[#6250D6]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {(['ALL', 'COMPLETED', 'GREEN', 'YELLOW', 'RED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab
                  ? 'bg-white text-[#0F1D3A] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F1D3A]'
              }`}
            >
              {tab === 'ALL'
                ? 'All'
                : tab === 'COMPLETED'
                  ? 'Analysed'
                  : tab === 'GREEN'
                    ? 'Verified'
                    : tab === 'YELLOW'
                      ? 'Review'
                      : 'Flagged'}
            </button>
          ))}
        </div>
      </div>

      {/* Table / Empty State */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center max-w-md mx-auto">
            <img
              src="/src/assets/images/empty_agreements_desk_1798003568788.jpg"
              alt="Clean stack of agreements on a desk"
              referrerPolicy="no-referrer"
              className="w-44 h-32 object-cover rounded-xl mx-auto mb-4 border border-slate-200"
            />
            <h3 className="text-base font-semibold text-[#0F1D3A]">
              {agreements.length === 0 ? 'No agreements yet' : 'No matching documents'}
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              {agreements.length === 0
                ? 'Upload your first rental lease, NDA, employment contract, or service agreement to begin.'
                : 'Try adjusting your search or filter selection.'}
            </p>
            {agreements.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#6250D6] text-white text-xs font-semibold hover:bg-[#4F3EC2] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Document
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8F9FC] text-xs font-semibold text-slate-500">
                  <th className="py-3 px-5">Document</th>
                  <th className="py-3 px-4 whitespace-nowrap">Type</th>
                  <th className="py-3 px-4 whitespace-nowrap">Verification</th>
                  <th className="py-3 px-4 whitespace-nowrap">Analysis</th>
                  <th className="py-3 px-4 whitespace-nowrap">Expiry</th>
                  <th className="py-3 px-4 whitespace-nowrap">Uploaded</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8F9FC] transition-colors">
                    <td className="py-3.5 px-5 max-w-xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-[#F6F4FF] text-[#6250D6] flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-[#0F1D3A] truncate">
                            {item.agreementTitle || item.fileName}
                          </p>
                          <p className="text-xs text-slate-500 truncate tabular-nums">
                            {item.fileName} · {formatFileSize(item.fileSize)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {item.documentType || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          item.verificationStatus === 'GREEN'
                            ? 'text-emerald-700'
                            : item.verificationStatus === 'YELLOW'
                              ? 'text-amber-700'
                              : item.verificationStatus === 'RED'
                                ? 'text-red-700'
                                : 'text-slate-500'
                        }
                      >
                        {item.verificationStatus === 'GREEN'
                          ? 'GREEN · Verified'
                          : item.verificationStatus === 'YELLOW'
                            ? 'YELLOW · Review'
                            : item.verificationStatus === 'RED'
                              ? 'RED · Not Legal'
                              : 'Pending'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {item.analysisStatus === 'COMPLETED'
                        ? 'Completed'
                        : item.analysisStatus === 'PROCESSING'
                          ? 'Processing'
                          : item.analysisStatus === 'FAILED'
                            ? 'Failed'
                            : 'Not Started'}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.expiryDate || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {formatFirestoreDate(item.createdAt)}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewAnalysis(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F6F4FF] text-[#4F3EC2] text-xs font-medium hover:bg-[#EDE9FE] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Analysis
                        </button>
                        <button
                          type="button"
                          onClick={() => onContinueChat(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#0F1D3A] hover:bg-slate-50 cursor-pointer"
                        >
                          <MessageSquareText className="w-3.5 h-3.5" />
                          Chat
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(item)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          aria-label={`Delete ${item.fileName}`}
                          title="Delete document"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-[#0A1429]/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !deleting && setConfirmDelete(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full shadow-xl panel-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mb-4">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-[#0F1D3A]">Delete this agreement?</h3>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              This permanently removes{' '}
              <span className="font-medium text-[#0F1D3A]">
                {confirmDelete.agreementTitle || confirmDelete.fileName}
              </span>
              , its extracted pages, analysis, and linked deadlines from your private account.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-60 cursor-pointer"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                Delete Document
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
