import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  Eye,
  FileWarning,
  HelpCircle,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Scale,
  Sparkles,
  Play,
} from 'lucide-react';
import {
  analyzeDocumentWithAI,
  fetchEli15,
  fetchNegotiationQuestions,
  runWhatIfWithAI,
} from '../lib/api';
import {
  getAgreementAnalysis,
  getAgreementPages,
  saveAgreementAnalysis,
  saveDeadline,
  updateAgreementAnalysisStatus,
} from '../lib/db';
import type {
  AgreementAnalysis,
  AgreementRecord,
  ClauseItem,
  Eli15Result,
  ExtractedPage,
  LanguageCode,
  NegotiationQuestionItem,
  SimulationResult,
} from '../lib/types';
import { SourceViewerModal } from './SourceViewerModal';

type WorkspaceTab = 'overview' | 'blindspots' | 'eli15' | 'simulator' | 'negotiation';

interface AnalysisWorkspaceViewProps {
  ownerId: string;
  agreement: AgreementRecord;
  defaultLanguage: LanguageCode;
  onBack: () => void;
  onOpenChat: (agreement: AgreementRecord) => void;
  onOpenFeedback: (agreement: AgreementRecord, context: 'analysis' | 'eli15' | 'simulator' | 'negotiation') => void;
  onRefreshData: () => Promise<void>;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

const SECTION_LABELS: {
  key: keyof AgreementAnalysis['sections'];
  label: string;
  tone?: 'warn' | 'default';
}[] = [
  { key: 'rightsAndResponsibilities', label: 'Rights and Responsibilities' },
  { key: 'paymentConditions', label: 'Payment Conditions' },
  { key: 'importantObligations', label: 'Important Obligations' },
  { key: 'terminationConditions', label: 'Termination Conditions' },
  { key: 'renewalConditions', label: 'Renewal Conditions' },
  { key: 'confidentialityClauses', label: 'Confidentiality Clauses' },
  { key: 'penaltyClauses', label: 'Penalty Clauses', tone: 'warn' },
  { key: 'disputeResolution', label: 'Dispute Resolution' },
  { key: 'potentiallyRiskyClauses', label: 'Potentially Risky Clauses', tone: 'warn' },
  { key: 'unclearOrIncompleteClauses', label: 'Unclear or Incomplete Clauses', tone: 'warn' },
];

const WHAT_IF_PRESETS = [
  'What if I pay my rent or fee late?',
  'What if I terminate the agreement early?',
  'What if the other party does not fulfil their responsibilities?',
  'What if I miss the renewal deadline?',
];

export function AnalysisWorkspaceView({
  ownerId,
  agreement,
  defaultLanguage,
  onBack,
  onOpenChat,
  onOpenFeedback,
  onRefreshData,
  onNotify,
}: AnalysisWorkspaceViewProps) {
  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [loading, setLoading] = useState(true);
  const [runningAnalysis, setRunningAnalysis] = useState(false);
  const [pages, setPages] = useState<ExtractedPage[]>([]);
  const [analysis, setAnalysis] = useState<AgreementAnalysis | null>(null);

  // Source viewer modal state
  const [viewer, setViewer] = useState<{
    open: boolean;
    page: number | null;
    quote: string;
  }>({ open: false, page: null, quote: '' });

  // ELI15 state
  const [eliLang, setEliLang] = useState<LanguageCode>(defaultLanguage);
  const [selectedClauseId, setSelectedClauseId] = useState<string>('');
  const [customClauseText, setCustomClauseText] = useState('');
  const [eliLoading, setEliLoading] = useState(false);
  const [eliResult, setEliResult] = useState<Eli15Result | null>(null);

  // What If Simulator state
  const [scenario, setScenario] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);

  // Negotiation Assistant state
  const [negFocus, setNegFocus] = useState('');
  const [negLoading, setNegLoading] = useState(false);
  const [negQuestions, setNegQuestions] = useState<NegotiationQuestionItem[]>([]);
  const [negClarifications, setNegClarifications] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [loadedPages, loadedAnalysis] = await Promise.all([
          getAgreementPages(ownerId, agreement.id),
          getAgreementAnalysis(agreement.id),
        ]);
        if (!active) return;
        setPages(loadedPages);
        setAnalysis(loadedAnalysis);
        if (loadedAnalysis) {
          setNegQuestions(loadedAnalysis.negotiationQuestions || []);
          if (loadedAnalysis.clauses?.[0]) {
            setSelectedClauseId(loadedAnalysis.clauses[0].id);
            setCustomClauseText(loadedAnalysis.clauses[0].originalText);
          }
        }
      } catch (err) {
        onNotify(
          'error',
          'Failed to load agreement data',
          err instanceof Error ? err.message : 'Please try again.',
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [agreement.id, ownerId, onNotify]);

  const handleRunAnalysis = async () => {
    if (pages.length === 0) {
      onNotify('error', 'No extracted text', 'Upload this document again to extract text.');
      return;
    }
    setRunningAnalysis(true);
    try {
      await updateAgreementAnalysisStatus(agreement.id, 'PROCESSING');
      const result = await analyzeDocumentWithAI(
        agreement.fileName,
        agreement.extractionMethod,
        pages,
      );
      await saveAgreementAnalysis(ownerId, agreement.id, result);
      const expiryEntry = result.importantDates?.find((d) => d.category === 'end');
      await updateAgreementAnalysisStatus(agreement.id, 'COMPLETED', expiryEntry?.date || undefined);

      // Add extracted dates if none existed before
      if (!analysis && result.importantDates?.length) {
        const title = agreement.agreementTitle || agreement.fileName;
        for (const dt of result.importantDates.slice(0, 12)) {
          if (!dt.date || !dt.title) continue;
          await saveDeadline({
            ownerId,
            agreementId: agreement.id,
            agreementTitle: title,
            title: dt.title,
            date: dt.date,
            category: dt.category || 'custom',
            description: dt.description || '',
            sourceRef: dt.sourceRef || '',
            reminderEnabled: dt.category === 'end' || dt.category === 'renewal',
            reminderDaysBefore: 7,
            reminderNote: 'Auto-extracted from agreement analysis',
          });
        }
      }

      const fresh: AgreementAnalysis = {
        ...result,
        ownerId,
        agreementId: agreement.id,
      };
      setAnalysis(fresh);
      setNegQuestions(result.negotiationQuestions || []);
      if (result.clauses?.[0]) {
        setSelectedClauseId(result.clauses[0].id);
        setCustomClauseText(result.clauses[0].originalText);
      }
      await onRefreshData();
      onNotify('success', 'Legal analysis complete', 'All sections, clauses, and blind spots updated.');
    } catch (err) {
      await updateAgreementAnalysisStatus(agreement.id, 'FAILED').catch(() => {});
      onNotify(
        'error',
        'Analysis failed',
        err instanceof Error ? err.message : 'Unable to analyse agreement.',
      );
    } finally {
      setRunningAnalysis(false);
    }
  };

  const handleExplainClause = async (clause?: ClauseItem, langOverride?: LanguageCode) => {
    const text = clause ? clause.originalText : customClauseText.trim();
    const title = clause ? clause.title : 'Selected Clause';
    const lang = langOverride || eliLang;

    if (clause) {
      setSelectedClauseId(clause.id);
      setCustomClauseText(clause.originalText);
      setTab('eli15');
    }
    if (text.length < 5) {
      onNotify('warning', 'Enter clause text', 'Select a clause or paste text to simplify.');
      return;
    }
    setEliLoading(true);
    try {
      const res = await fetchEli15(text, lang, title);
      setEliResult(res);
    } catch (err) {
      onNotify(
        'error',
        'Could not simplify clause',
        err instanceof Error ? err.message : 'Try again shortly.',
      );
    } finally {
      setEliLoading(false);
    }
  };

  const handleSimulate = async (overrideScenario?: string) => {
    const q = (overrideScenario ?? scenario).trim();
    if (q.length < 5) {
      onNotify('warning', 'Describe a situation', 'Enter at least a short hypothetical question.');
      return;
    }
    if (overrideScenario) setScenario(overrideScenario);
    setSimLoading(true);
    try {
      const res = await runWhatIfWithAI(q, pages);
      setSimResult(res);
    } catch (err) {
      onNotify(
        'error',
        'Simulation failed',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSimLoading(false);
    }
  };

  const handleRefreshNegotiation = async () => {
    setNegLoading(true);
    try {
      const res = await fetchNegotiationQuestions(pages, negFocus.trim() || undefined);
      setNegQuestions(res.questions || []);
      setNegClarifications(res.clarificationPoints || []);
      onNotify('success', 'Negotiation questions updated', 'Review and copy questions you want to ask.');
    } catch (err) {
      onNotify(
        'error',
        'Generation failed',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setNegLoading(false);
    }
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
      onNotify('success', 'Copied to clipboard');
    } catch {
      onNotify('warning', 'Copy unavailable', 'Please copy the text manually.');
    }
  };

  const openSource = (pageNumber: number | null, quote: string) => {
    setViewer({ open: true, page: pageNumber, quote });
  };

  return (
    <div className="space-y-6 panel-enter">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0F1D3A] mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to My Agreements
          </button>
          <h2 className="font-display text-xl font-bold text-[#0F1D3A] truncate">
            {agreement.agreementTitle || agreement.fileName}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {agreement.documentType || 'Legal Document'} ·{' '}
            <span className="tabular-nums">{pages.length || agreement.pageCount} pages</span> ·{' '}
            Extraction: {agreement.extractionMethod} · Verification:{' '}
            <span
              className={
                agreement.verificationStatus === 'GREEN'
                  ? 'text-emerald-700 font-semibold'
                  : agreement.verificationStatus === 'YELLOW'
                    ? 'text-amber-700 font-semibold'
                    : 'text-red-700 font-semibold'
              }
            >
              {agreement.verificationStatus}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openSource(1, '')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-[#0F1D3A] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            Read Document
          </button>
          <button
            type="button"
            onClick={() => onOpenChat(agreement)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6250D6] text-white text-xs font-semibold hover:bg-[#4F3EC2] cursor-pointer whitespace-nowrap"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            Ask My Agreement
          </button>
          <button
            type="button"
            disabled={runningAnalysis || loading}
            onClick={handleRunAnalysis}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {runningAnalysis ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {analysis ? 'Re-analyse' : 'Run Analysis'}
          </button>
        </div>
      </div>

      {/* Feature Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
        {(
          [
            { id: 'overview', label: 'Analysis & Clauses', icon: Scale },
            { id: 'blindspots', label: 'Blind Spot Detector', icon: FileWarning },
            { id: 'eli15', label: "Explain Like I'm 15", icon: BookOpen },
            { id: 'simulator', label: 'What If Simulator', icon: Play },
            { id: 'negotiation', label: 'Negotiation Assistant', icon: HelpCircle },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id
                  ? 'bg-white text-[#0F1D3A] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F1D3A]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#6250D6] mx-auto mb-3" />
          <p className="text-sm text-slate-600">Loading agreement pages and analysis...</p>
        </div>
      ) : !analysis && tab === 'overview' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
          <Scale className="w-10 h-10 text-[#6250D6] mx-auto mb-3" />
          <h3 className="text-lg font-semibold text-[#0F1D3A]">Ready for legal analysis</h3>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Run Gemini AI analysis to extract clauses with page references, organized sections,
            blind spots, deadlines, and negotiation questions.
          </p>
          <button
            type="button"
            disabled={runningAnalysis}
            onClick={handleRunAnalysis}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 cursor-pointer"
          >
            {runningAnalysis ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Analysing agreement...
              </>
            ) : (
              'Proceed to Legal Analysis'
            )}
          </button>
        </div>
      ) : (
        <>
          {/* TAB 1: ANALYSIS & CLAUSES */}
          {tab === 'overview' && analysis && (
            <div className="space-y-6">
              {/* Overview & Parties */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6">
                  <h3 className="text-base font-semibold text-[#0F1D3A]">Agreement Overview</h3>
                  <p className="mt-2.5 text-sm text-slate-700 leading-relaxed">{analysis.overview}</p>
                  {analysis.limitations && (
                    <p className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 italic leading-relaxed">
                      {analysis.limitations}
                    </p>
                  )}
                </section>

                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <h3 className="text-base font-semibold text-[#0F1D3A]">Parties Involved</h3>
                  {analysis.parties?.length ? (
                    <div className="mt-3 space-y-3">
                      {analysis.parties.map((p, idx) => (
                        <div key={idx} className="pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
                          <p className="text-sm font-semibold text-[#0F1D3A]">{p.name}</p>
                          <p className="text-xs text-[#6250D6] font-medium">{p.role}</p>
                          {p.details && <p className="text-xs text-slate-600 mt-0.5">{p.details}</p>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">No parties clearly identified.</p>
                  )}
                </section>
              </div>

              {/* Organized Sections */}
              <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {SECTION_LABELS.map(({ key, label, tone }) => {
                  const items = analysis.sections?.[key] || [];
                  return (
                    <div
                      key={key}
                      className={`rounded-xl border p-5 ${
                        tone === 'warn'
                          ? 'bg-[#FFFDFB] border-amber-200/80'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <h4 className="text-sm font-semibold text-[#0F1D3A] mb-2.5">{label}</h4>
                      {items.length > 0 ? (
                        <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-4">
                          {items.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-500">Not explicitly mentioned.</p>
                      )}
                    </div>
                  );
                })}
              </section>

              {/* Extracted Clauses with Exact Source Citations */}
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h3 className="text-base font-semibold text-[#0F1D3A]">
                    Extracted Clauses ({analysis.clauses?.length || 0})
                  </h3>
                  <button
                    type="button"
                    onClick={() => onOpenFeedback(agreement, 'analysis')}
                    className="text-xs font-medium text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer"
                  >
                    Rate this analysis
                  </button>
                </div>

                {(analysis.clauses || []).map((clause) => (
                  <article
                    key={clause.id}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div>
                        <h4 className="text-base font-semibold text-[#0F1D3A]">{clause.title}</h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {clause.category} ·{' '}
                          {clause.pageNumber ? `Page ${clause.pageNumber}` : 'Page unavailable'} ·{' '}
                          {clause.sectionReference}
                          {clause.quoteVerified ? ' · Exact text matched' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openSource(clause.pageNumber, clause.originalText)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#0F1D3A] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Source
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExplainClause(clause)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F6F4FF] text-[#4F3EC2] text-xs font-medium hover:bg-[#EDE9FE] cursor-pointer whitespace-nowrap"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          Simplify (ELI15)
                        </button>
                      </div>
                    </div>

                    <div className="bg-[#F8F9FC] border border-slate-200/80 rounded-lg p-3.5">
                      <p className="text-[11px] font-semibold text-slate-500 mb-1">Original Text</p>
                      <p className="text-xs text-slate-800 leading-relaxed italic">
                        “{clause.originalText}”
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                      <div>
                        <p className="text-xs font-semibold text-[#0F1D3A] mb-1">Simple Explanation</p>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          {clause.simpleExplanation}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#0F1D3A] mb-1">Potential Concerns</p>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          {clause.potentialConcerns}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
                      Reference: {clause.supportingReference}
                    </p>
                  </article>
                ))}
              </section>
            </div>
          )}

          {/* TAB 2: BLIND SPOT DETECTOR */}
          {tab === 'blindspots' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="text-base font-semibold text-[#0F1D3A]">Blind Spot Detector</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Distinguishes genuinely missing details, unreadable/unextracted sections, and
                  optional clauses worth discussing before signing. Absence of a clause is not
                  automatically a legal violation.
                </p>
              </div>

              {!analysis?.blindSpots?.length ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                  Run legal analysis first to detect missing or unclear items.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {analysis.blindSpots.map((spot, idx) => (
                    <article
                      key={idx}
                      className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[#0F1D3A]">{spot.title}</h4>
                        <span
                          className={`text-xs font-semibold ${
                            spot.classification === 'genuinely_missing'
                              ? 'text-red-700'
                              : spot.classification === 'not_extractable'
                                ? 'text-amber-700'
                                : 'text-[#6250D6]'
                          }`}
                        >
                          {spot.classification === 'genuinely_missing'
                            ? 'Genuinely missing from text'
                            : spot.classification === 'not_extractable'
                              ? 'Could not be extracted'
                              : 'Worth considering'}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed">{spot.explanation}</p>
                      <p className="text-xs text-slate-600">
                        <span className="font-semibold text-[#0F1D3A]">Why clarification matters:</span>{' '}
                        {spot.whyItMatters}
                      </p>
                      <div className="bg-[#F6F4FF] rounded-lg p-3 text-xs text-[#0F1D3A]">
                        <span className="font-semibold text-[#4F3EC2]">Suggested question to ask:</span>{' '}
                        {spot.suggestedQuestion}
                      </div>
                      <p className="text-xs text-slate-500">Reference: {spot.documentReference}</p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: EXPLAIN LIKE I'M 15 */}
          {tab === 'eli15' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#0F1D3A]">
                      Explain Like I&apos;m 15
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Turn dense legal wording into everyday language with real-life examples.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
                    {(
                      [
                        { id: 'en', label: 'English' },
                        { id: 'te', label: 'తెలుగు' },
                        { id: 'hi', label: 'हिन्दी' },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          setEliLang(l.id);
                          if (eliResult && customClauseText.trim().length >= 5) {
                            handleExplainClause(undefined, l.id);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                          eliLang === l.id
                            ? 'bg-white text-[#0F1D3A] shadow-xs'
                            : 'text-slate-600 hover:text-[#0F1D3A]'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>

                {analysis?.clauses?.length ? (
                  <div>
                    <label
                      htmlFor="eli-clause-select"
                      className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
                    >
                      Pick an extracted clause
                    </label>
                    <select
                      id="eli-clause-select"
                      value={selectedClauseId}
                      onChange={(e) => {
                        const chosen = analysis.clauses.find((c) => c.id === e.target.value);
                        setSelectedClauseId(e.target.value);
                        if (chosen) setCustomClauseText(chosen.originalText);
                      }}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-[#0F1D3A] bg-white"
                    >
                      {analysis.clauses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title} {c.pageNumber ? `(Page ${c.pageNumber})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div>
                  <label
                    htmlFor="eli-clause-text"
                    className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
                  >
                    Legal language to simplify
                  </label>
                  <textarea
                    id="eli-clause-text"
                    rows={4}
                    value={customClauseText}
                    onChange={(e) => setCustomClauseText(e.target.value)}
                    placeholder="Paste or select a clause, e.g., The tenant shall be liable for any damages arising from negligence."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-[#0F1D3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#6250D6]/20 focus:border-[#6250D6]"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={eliLoading}
                    onClick={() => handleExplainClause()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 cursor-pointer"
                  >
                    {eliLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Simplifying...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Explain Simply
                      </>
                    )}
                  </button>
                  {eliResult && (
                    <button
                      type="button"
                      onClick={() => onOpenFeedback(agreement, 'eli15')}
                      className="text-xs font-medium text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer"
                    >
                      Was this helpful?
                    </button>
                  )}
                </div>
              </div>

              {eliResult && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 panel-enter">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 mb-1">
                      1. Original Legal Language
                    </p>
                    <p className="text-sm text-slate-700 bg-[#F8F9FC] p-3.5 rounded-lg italic border border-slate-200/70">
                      “{eliResult.originalLegalLanguage}”
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#6250D6] mb-1">2. Simple Meaning</p>
                    <p className="text-base text-[#0F1D3A] leading-relaxed font-medium">
                      {eliResult.simpleMeaning}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <p className="text-xs font-semibold text-[#0F1D3A] mb-1">
                        3. Real-Life Example
                      </p>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {eliResult.realLifeExample}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#0F1D3A] mb-1">
                        4. What This Means for You
                      </p>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {eliResult.whatThisMeansForYou}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#0F1D3A] mb-1.5">
                      5. Important Things to Notice
                    </p>
                    <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                      {eliResult.importantThingsToNotice.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: WHAT IF SIMULATOR */}
          {tab === 'simulator' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-[#0F1D3A]">What If Simulator</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Test hypothetical situations against the actual text of your uploaded agreement.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {WHAT_IF_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleSimulate(preset)}
                      className="px-3 py-1.5 rounded-lg bg-[#F6F4FF] border border-[#DDD6FE] text-xs font-medium text-[#4F3EC2] hover:bg-[#EDE9FE] cursor-pointer text-left"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={scenario}
                    onChange={(e) => setScenario(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSimulate();
                    }}
                    placeholder="Type a hypothetical question about this agreement..."
                    className="flex-1 px-4 py-2.5 rounded-lg border border-slate-300 text-sm text-[#0F1D3A] focus:outline-none focus:ring-2 focus:ring-[#6250D6]/20 focus:border-[#6250D6]"
                  />
                  <button
                    type="button"
                    disabled={simLoading}
                    onClick={() => handleSimulate()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 cursor-pointer shrink-0"
                  >
                    {simLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                    Simulate
                  </button>
                </div>
              </div>

              {simResult && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 panel-enter">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p
                        className={`text-xs font-semibold ${
                          simResult.addressedInContract ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {simResult.addressedInContract
                          ? 'Addressed in uploaded agreement'
                          : 'Not directly addressed in uploaded agreement'}
                      </p>
                      <h4 className="text-base font-semibold text-[#0F1D3A] mt-1">
                        {simResult.summary}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenFeedback(agreement, 'simulator')}
                      className="text-xs font-medium text-[#6250D6] shrink-0 cursor-pointer"
                    >
                      Feedback
                    </button>
                  </div>

                  <p className="text-sm text-slate-700 leading-relaxed">
                    {simResult.howConditionsApply}
                  </p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-[#F8F9FC] border border-slate-200 rounded-lg p-4">
                      <p className="text-xs font-semibold text-[#0F1D3A] mb-2">
                        Explicit Written Contract Terms
                      </p>
                      <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                        {simResult.writtenContractTerms.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="bg-[#FFFDFB] border border-amber-200/80 rounded-lg p-4">
                      <p className="text-xs font-semibold text-[#0F1D3A] mb-2">
                        Assumptions &amp; Practical Notes (Not Guaranteed)
                      </p>
                      <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                        {simResult.assumptionsOrPracticalNotes.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {simResult.possibleConsequences?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-[#0F1D3A] mb-1.5">
                        Possible Consequences Mentioned
                      </p>
                      <ul className="space-y-1 text-sm text-slate-700 list-disc pl-5">
                        {simResult.possibleConsequences.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {simResult.citations?.length > 0 && (
                    <div className="space-y-2 pt-3 border-t border-slate-100">
                      <p className="text-xs font-semibold text-[#0F1D3A]">Supporting References</p>
                      {simResult.citations.map((cit, idx) => (
                        <div
                          key={idx}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F6F4FF] rounded-lg p-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-[#4F3EC2]">
                              {cit.pageNumber ? `Page ${cit.pageNumber}` : 'Page unavailable'} ·{' '}
                              {cit.sectionOrParagraph}
                            </p>
                            <p className="text-xs text-slate-700 italic mt-0.5 line-clamp-2">
                              “{cit.quote}”
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openSource(cit.pageNumber, cit.quote)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#DDD6FE] text-xs font-medium text-[#4F3EC2] hover:bg-[#EDE9FE] shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View Source
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs text-slate-500 italic">{simResult.disclaimer}</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: NEGOTIATION ASSISTANT */}
          {tab === 'negotiation' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#0F1D3A]">
                      Negotiation Assistant
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Thoughtful questions to clarify with the other party before signing. Your
                      original document is never rewritten.
                    </p>
                  </div>
                  {negQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          negQuestions
                            .map((q, i) => `${i + 1}. [${q.topic}] ${q.question}\n   (${q.reason})`)
                            .join('\n\n'),
                          'all-neg',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-[#0F1D3A] hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      {copiedId === 'all-neg' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Copy All Questions
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={negFocus}
                    onChange={(e) => setNegFocus(e.target.value)}
                    placeholder="Optional focus (e.g., security deposit refund, notice period, penalty caps)"
                    className="flex-1 px-4 py-2.5 rounded-lg border border-slate-300 text-sm text-[#0F1D3A]"
                  />
                  <button
                    type="button"
                    disabled={negLoading}
                    onClick={handleRefreshNegotiation}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 cursor-pointer shrink-0"
                  >
                    {negLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    {negQuestions.length > 0 ? 'Generate More' : 'Generate Questions'}
                  </button>
                </div>
              </div>

              {negQuestions.length > 0 ? (
                <div className="space-y-3">
                  {negQuestions.map((q, idx) => {
                    const rowId = `neg-${idx}`;
                    return (
                      <div
                        key={idx}
                        className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-4"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <p className="text-xs font-semibold text-[#6250D6]">
                            {q.topic} · {q.clauseReference}
                          </p>
                          <p className="text-sm font-medium text-[#0F1D3A] leading-relaxed">
                            {q.question}
                          </p>
                          <p className="text-xs text-slate-600">{q.reason}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyText(q.question, rowId)}
                          className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-[#0F1D3A] hover:bg-slate-50 cursor-pointer shrink-0"
                          aria-label="Copy question"
                        >
                          {copiedId === rowId ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                  Generate questions above to prepare for your discussion with the other party.
                </div>
              )}

              {negClarifications.length > 0 && (
                <div className="bg-[#F6F4FF] border border-[#DDD6FE] rounded-xl p-5">
                  <p className="text-xs font-semibold text-[#4F3EC2] mb-2">
                    Additional Points Worth Clarifying
                  </p>
                  <ul className="space-y-1 text-xs text-[#0F1D3A] list-disc pl-4">
                    {negClarifications.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <SourceViewerModal
        open={viewer.open}
        onClose={() => setViewer({ open: false, page: null, quote: '' })}
        documentTitle={agreement.agreementTitle || agreement.fileName}
        pages={pages}
        initialPage={viewer.page}
        highlightQuote={viewer.quote}
      />
    </div>
  );
}
