import { useEffect, useState, type FormEvent } from 'react';
import { Star, CheckCircle2, ShieldAlert, Loader2, Trash2 } from 'lucide-react';
import {
  deleteFeedbackRecord,
  listAllFeedbackAdmin,
  submitFeedback,
  updateFeedbackStatusAdmin,
} from '../lib/db';
import type { AgreementRecord, FeedbackRecord, UserProfile } from '../lib/types';
import { formatFirestoreDate } from '../lib/validation';

interface FeedbackViewProps {
  userProfile: UserProfile;
  isAdmin: boolean;
  agreements: AgreementRecord[];
  feedbackList: FeedbackRecord[];
  initialAgreementId?: string | null;
  initialContext?: FeedbackRecord['context'];
  onRefreshFeedback: () => Promise<void>;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function FeedbackView({
  userProfile,
  isAdmin,
  agreements,
  feedbackList,
  initialAgreementId,
  initialContext,
  onRefreshFeedback,
  onNotify,
}: FeedbackViewProps) {
  const [rating, setRating] = useState(5);
  const [helpful, setHelpful] = useState(true);
  const [reportedIncorrect, setReportedIncorrect] = useState(false);
  const [context, setContext] = useState<FeedbackRecord['context']>(initialContext || 'general');
  const [agreementId, setAgreementId] = useState(initialAgreementId || '');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedThanks, setSubmittedThanks] = useState(false);

  // Admin panel state
  const [adminView, setAdminView] = useState<'submit' | 'admin'>('submit');
  const [adminItems, setAdminItems] = useState<FeedbackRecord[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);

  useEffect(() => {
    if (initialContext) setContext(initialContext);
    if (initialAgreementId) setAgreementId(initialAgreementId);
  }, [initialAgreementId, initialContext]);

  useEffect(() => {
    if (!isAdmin || adminView !== 'admin') return;
    setAdminLoading(true);
    listAllFeedbackAdmin()
      .then(setAdminItems)
      .catch((err) => {
        onNotify('error', 'Admin load failed', err instanceof Error ? err.message : undefined);
      })
      .finally(() => setAdminLoading(false));
  }, [isAdmin, adminView, onNotify]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const target = agreements.find((a) => a.id === agreementId);
      await submitFeedback({
        ownerId: userProfile.uid,
        userName: userProfile.fullName,
        userEmail: userProfile.email || '',
        agreementId: target?.id,
        agreementTitle: target ? target.agreementTitle || target.fileName : undefined,
        context,
        rating,
        helpful,
        reportedIncorrect,
        comment: comment.trim(),
      });
      setSubmittedThanks(true);
      setComment('');
      setReportedIncorrect(false);
      await onRefreshFeedback();
      onNotify('success', 'Thank you for your feedback!', 'Your response has been saved securely.');
    } catch (err) {
      onNotify('error', 'Submission failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminStatus = async (id: string, status: FeedbackRecord['status']) => {
    try {
      await updateFeedbackStatusAdmin(id, status);
      setAdminItems((prev) => prev.map((item) => (item.id === id ? { ...item, status } : item)));
      onNotify('success', 'Status updated', `Marked as ${status}.`);
    } catch (err) {
      onNotify('error', 'Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteFeedbackRecord(id);
      setAdminItems((prev) => prev.filter((item) => item.id !== id));
      await onRefreshFeedback();
      onNotify('success', 'Feedback removed');
    } catch (err) {
      onNotify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6 panel-enter">
      {isAdmin && (
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setAdminView('submit')}
            className={`px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              adminView === 'submit' ? 'bg-white text-[#0F1D3A] shadow-xs' : 'text-slate-600'
            }`}
          >
            Submit &amp; History
          </button>
          <button
            type="button"
            onClick={() => setAdminView('admin')}
            className={`px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              adminView === 'admin' ? 'bg-white text-[#0F1D3A] shadow-xs' : 'text-slate-600'
            }`}
          >
            Admin Feedback Dashboard
          </button>
        </div>
      )}

      {adminView === 'submit' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Feedback Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div>
              <h2 className="text-lg font-semibold text-[#0F1D3A]">Share Your Feedback</h2>
              <p className="text-xs text-slate-600 mt-1">
                Help improve explanation clarity and report any inaccurate AI output.
              </p>
            </div>

            {submittedThanks && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  Thank you for helping us improve LegalEase AI. Your feedback has been recorded.
                </span>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold text-[#0F1D3A] mb-2">Five-star rating</p>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className="p-1 cursor-pointer transition-transform hover:scale-110"
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star
                      className={`w-7 h-7 ${
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
                <span className="ml-2 text-sm font-mono tabular-nums text-slate-600">
                  {rating}/5
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
                  Feature / Context
                </label>
                <select
                  value={context}
                  onChange={(e) => setContext(e.target.value as FeedbackRecord['context'])}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="analysis">Document Analysis</option>
                  <option value="chat">Ask My Agreement Chat</option>
                  <option value="eli15">Explain Like I&apos;m 15</option>
                  <option value="simulator">What If Simulator</option>
                  <option value="negotiation">Negotiation Assistant</option>
                  <option value="general">General Experience</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
                  Related Agreement (optional)
                </label>
                <select
                  value={agreementId}
                  onChange={(e) => setAgreementId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">None / General</option>
                  {agreements.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.agreementTitle || a.fileName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#0F1D3A] mb-2">
                Was this explanation helpful?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHelpful(true)}
                  className={`px-4 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                    helpful
                      ? 'bg-[#F6F4FF] border-[#7C6AE6] text-[#4F3EC2]'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  Yes, helpful
                </button>
                <button
                  type="button"
                  onClick={() => setHelpful(false)}
                  className={`px-4 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                    !helpful
                      ? 'bg-red-50 border-red-300 text-red-700'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  No, needs work
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FFFDFB] border border-amber-200/80 cursor-pointer">
              <input
                type="checkbox"
                checked={reportedIncorrect}
                onChange={(e) => setReportedIncorrect(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <p className="text-xs font-semibold text-[#0F1D3A]">
                  Report an incorrect or misleading AI answer
                </p>
                <p className="text-[11px] text-slate-600">
                  Flags this entry for administrator review.
                </p>
              </div>
            </label>

            <div>
              <label
                htmlFor="feedback-comment"
                className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
              >
                Comments or details
              </label>
              <textarea
                id="feedback-comment"
                rows={4}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share what worked well or describe any clause/citation that looked off..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-[#0F1D3A]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Submit Feedback
            </button>
          </form>

          {/* User Feedback History */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-[#0F1D3A]">
                Your Feedback History ({feedbackList.length})
              </h3>
            </div>
            {feedbackList.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 text-center">
                No feedback submitted yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {feedbackList.map((item) => (
                  <div key={item.id} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0F1D3A] capitalize">
                        {item.context} · {item.rating}/5 stars
                      </p>
                      <span className="text-[11px] font-medium text-slate-500 capitalize">
                        {item.status}
                      </span>
                    </div>
                    {item.comment && (
                      <p className="text-xs text-slate-700 leading-relaxed">{item.comment}</p>
                    )}
                    <p className="text-[11px] text-slate-400">
                      {item.reportedIncorrect ? 'Flagged as incorrect · ' : ''}
                      {formatFirestoreDate(item.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Admin Feedback Dashboard */
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-5 h-5 text-[#6250D6]" />
              <div>
                <h2 className="text-base font-semibold text-[#0F1D3A]">
                  Administrator Feedback Dashboard
                </h2>
                <p className="text-xs text-slate-500">
                  Review submitted ratings and incorrect-answer reports across all users.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {adminItems.length} entries
            </span>
          </div>

          {adminLoading ? (
            <div className="p-10 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#6250D6] mx-auto" />
            </div>
          ) : adminItems.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">No feedback entries found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {adminItems.map((item) => (
                <div
                  key={item.id}
                  className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[#0F1D3A]">{item.userName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="capitalize text-slate-600">{item.context}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums text-amber-600 font-semibold">
                        {item.rating}/5
                      </span>
                      {item.reportedIncorrect && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="font-semibold text-red-600">Incorrect answer reported</span>
                        </>
                      )}
                    </div>
                    {item.agreementTitle && (
                      <p className="text-xs text-slate-500">Agreement: {item.agreementTitle}</p>
                    )}
                    <p className="text-sm text-slate-700">
                      {item.comment || (item.helpful ? 'Marked helpful (no comment)' : 'Marked not helpful (no comment)')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label="Moderation status"
                      value={item.status}
                      onChange={(e) =>
                        handleAdminStatus(item.id, e.target.value as FeedbackRecord['status'])
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="new">New</option>
                      <option value="reviewed">Reviewed</option>
                      <option value="resolved">Resolved</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      aria-label="Delete entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
