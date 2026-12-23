import {
  Upload,
  FileText,
  CalendarClock,
  MessageSquareText,
  ArrowRight,
  Star,
  AlertCircle,
} from 'lucide-react';
import type {
  AgreementRecord,
  AppRoute,
  ConversationRecord,
  DeadlineRecord,
  FeedbackRecord,
  UserProfile,
} from '../lib/types';
import { daysUntilDate, formatFirestoreDate } from '../lib/validation';

interface DashboardViewProps {
  userProfile: UserProfile;
  agreements: AgreementRecord[];
  conversations: ConversationRecord[];
  deadlines: DeadlineRecord[];
  feedbackList: FeedbackRecord[];
  loading: boolean;
  geminiConfigured: boolean | null;
  onNavigate: (route: AppRoute) => void;
  onOpenAgreement: (agreement: AgreementRecord) => void;
  onOpenConversation: (conv: ConversationRecord) => void;
}

export function DashboardView({
  userProfile,
  agreements,
  conversations,
  deadlines,
  feedbackList,
  loading,
  geminiConfigured,
  onNavigate,
  onOpenAgreement,
  onOpenConversation,
}: DashboardViewProps) {
  const totalAnalysed = agreements.filter((a) => a.analysisStatus === 'COMPLETED').length;
  const totalProcessing = agreements.filter((a) => a.analysisStatus === 'PROCESSING').length;
  const upcomingDeadlines = deadlines
    .map((d) => ({ ...d, daysLeft: daysUntilDate(d.date) }))
    .filter((d) => d.daysLeft === null || d.daysLeft >= 0)
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));

  const firstName = userProfile.fullName.split(/\s+/)[0] || userProfile.fullName;

  return (
    <div className="space-y-6 panel-enter">
      {/* Configuration notice only if Gemini key is missing */}
      {geminiConfigured === false && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <p className="font-semibold">AI key configuration required</p>
            <p className="text-xs mt-0.5 text-amber-800">
              GEMINI_API_KEY is not yet configured on the server. Add it in Settings &gt; Secrets to
              enable document OCR, verification, analysis, and grounded chat.
            </p>
          </div>
        </div>
      )}

      {/* Editorial Welcome Banner */}
      <section className="relative rounded-2xl overflow-hidden bg-[#0F1D3A] text-white border border-slate-200/10">
        <img
          src="/src/assets/images/dashboard_banner_bg_1798003568887.jpg"
          alt="Abstract white paper layers and glass planes"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0F1D3A] via-[#0F1D3A]/92 to-[#18294F]/70" />
        <div className="relative z-10 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
          <div className="max-w-xl">
            <p className="text-xs font-medium text-[#C4B5FD]">LegalEase AI Workspace</p>
            <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Welcome back, {firstName}
            </h2>
            <p className="mt-2 text-sm text-slate-200 leading-relaxed">
              Understand every agreement before you sign. Upload a contract to verify it, spot blind
              spots, inspect exact page citations, and track key deadlines.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#7C6AE6] text-white text-sm font-semibold hover:bg-[#6250D6] transition-colors shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Upload New Agreement
          </button>
        </div>
      </section>

      {/* KPI Metrics Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Documents Analysed</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#0F1D3A] tabular-nums">
            {loading ? '—' : totalAnalysed}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {agreements.length} uploaded total
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Documents Processing</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#0F1D3A] tabular-nums">
            {loading ? '—' : totalProcessing}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active AI reviews</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Completed Analyses</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#6250D6] tabular-nums">
            {loading ? '—' : totalAnalysed}
          </p>
          <p className="mt-1 text-xs text-slate-500">Ready for Q&amp;A &amp; tools</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Upcoming Deadlines</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#0F1D3A] tabular-nums">
            {loading ? '—' : upcomingDeadlines.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {upcomingDeadlines[0]?.daysLeft !== null && upcomingDeadlines[0]?.daysLeft !== undefined
              ? `Next in ${upcomingDeadlines[0].daysLeft} days`
              : 'Across your agreements'}
          </p>
        </div>
      </section>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Documents (2/3 width) */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-[#0F1D3A]">Recent Documents</h3>
            <button
              type="button"
              onClick={() => onNavigate('agreements')}
              className="text-xs font-medium text-[#6250D6] hover:text-[#4F3EC2] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : agreements.length === 0 ? (
            <div className="p-8 flex flex-col sm:flex-row items-center gap-6">
              <img
                src="/src/assets/images/empty_agreements_desk_1798003568788.jpg"
                alt="Stack of clean contract papers beside a glass prism"
                referrerPolicy="no-referrer"
                className="w-40 h-28 object-cover rounded-xl shrink-0 border border-slate-200"
              />
              <div>
                <h4 className="text-sm font-semibold text-[#0F1D3A]">No agreements uploaded yet</h4>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed max-w-sm">
                  Upload a PDF, DOCX, TXT, or scanned image agreement to verify its structure and get
                  plain-language, citation-backed analysis.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F1D3A] text-white text-xs font-medium hover:bg-[#18294F] transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload First Agreement
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {agreements.slice(0, 5).map((docItem) => (
                <button
                  key={docItem.id}
                  type="button"
                  onClick={() => onOpenAgreement(docItem)}
                  className="w-full px-6 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#F8F9FC] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#F6F4FF] text-[#6250D6] flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F1D3A] truncate">
                        {docItem.agreementTitle || docItem.fileName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {docItem.documentType || 'Pending verification'} ·{' '}
                        <span className="tabular-nums">{docItem.pageCount} pages</span> ·{' '}
                        {formatFirestoreDate(docItem.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-xs font-semibold ${
                        docItem.verificationStatus === 'GREEN'
                          ? 'text-emerald-700'
                          : docItem.verificationStatus === 'YELLOW'
                            ? 'text-amber-700'
                            : docItem.verificationStatus === 'RED'
                              ? 'text-red-700'
                              : 'text-slate-500'
                      }`}
                    >
                      {docItem.verificationStatus === 'GREEN'
                        ? 'Verified'
                        : docItem.verificationStatus === 'YELLOW'
                          ? 'Review Needed'
                          : docItem.verificationStatus === 'RED'
                            ? 'Not Legal'
                            : 'Pending'}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {docItem.analysisStatus === 'COMPLETED'
                        ? 'Analysed'
                        : docItem.analysisStatus === 'PROCESSING'
                          ? 'Processing'
                          : 'Not analysed'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming Deadlines (1/3 width) */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-[#0F1D3A]">Upcoming Deadlines</h3>
            <button
              type="button"
              onClick={() => onNavigate('deadlines')}
              className="text-xs font-medium text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer whitespace-nowrap"
            >
              Tracker
            </button>
          </div>
          {upcomingDeadlines.length === 0 ? (
            <div className="p-6 text-center my-auto">
              <CalendarClock className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs text-slate-500 leading-relaxed">
                Dates extracted from your agreements appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingDeadlines.slice(0, 5).map((dl) => (
                <div key={dl.id} className="px-5 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-[#0F1D3A] leading-snug">{dl.title}</p>
                    {dl.daysLeft !== null && (
                      <span
                        className={`text-xs font-mono tabular-nums shrink-0 font-semibold ${
                          dl.daysLeft <= 7
                            ? 'text-red-600'
                            : dl.daysLeft <= 30
                              ? 'text-amber-600'
                              : 'text-slate-600'
                        }`}
                      >
                        {dl.daysLeft === 0 ? 'Today' : `${dl.daysLeft}d`}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 truncate">
                    {dl.date} · {dl.agreementTitle}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Two-Column Row: Conversations & Feedback History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-[#0F1D3A]">Recent AI Conversations</h3>
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="text-xs font-medium text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer whitespace-nowrap"
            >
              Open assistant
            </button>
          </div>
          {conversations.length === 0 ? (
            <div className="p-6 flex items-center gap-3 text-slate-500 text-xs">
              <MessageSquareText className="w-5 h-5 text-slate-300 shrink-0" />
              <span>Start asking questions in Ask My Agreement once a document is analysed.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {conversations.slice(0, 4).map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onOpenConversation(conv)}
                  className="w-full px-6 py-3.5 text-left hover:bg-[#F8F9FC] transition-colors cursor-pointer"
                >
                  <p className="text-sm font-medium text-[#0F1D3A] truncate">{conv.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {conv.agreementTitle} · <span className="tabular-nums">{conv.messageCount}</span>{' '}
                    messages
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-[#0F1D3A]">Feedback History</h3>
            <button
              type="button"
              onClick={() => onNavigate('feedback')}
              className="text-xs font-medium text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer whitespace-nowrap"
            >
              Submit feedback
            </button>
          </div>
          {feedbackList.length === 0 ? (
            <div className="p-6 flex items-center gap-3 text-slate-500 text-xs">
              <Star className="w-5 h-5 text-slate-300 shrink-0" />
              <span>Your ratings and accuracy reports will appear here after you submit feedback.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {feedbackList.slice(0, 4).map((fb) => (
                <div key={fb.id} className="px-6 py-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-[#0F1D3A] capitalize">
                      {fb.context} feedback
                    </p>
                    <span className="text-xs font-mono tabular-nums text-amber-600 font-semibold">
                      {fb.rating}/5
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {fb.comment || (fb.helpful ? 'Marked helpful' : 'Marked needs improvement')} ·{' '}
                    {fb.status}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
