import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Plus,
  Trash2,
  Copy,
  Check,
  Eye,
  Loader2,
  MessageSquareText,
  Eraser,
  Flag,
} from 'lucide-react';
import { askAgreementChat } from '../lib/api';
import {
  appendChatMessage,
  clearConversationMessages,
  createConversation,
  deleteConversation,
  getAgreementPages,
  listConversationMessages,
} from '../lib/db';
import type {
  AgreementRecord,
  ChatMessageRecord,
  ConversationRecord,
  ExtractedPage,
} from '../lib/types';
import { SourceViewerModal } from './SourceViewerModal';

const SUGGESTED_QUESTIONS = [
  'What are my main responsibilities?',
  'Explain the payment conditions.',
  'When does this agreement expire?',
  'What happens if I terminate early?',
  'Explain clause number 5.',
  'Are there any unclear conditions?',
];

interface ChatViewProps {
  ownerId: string;
  agreements: AgreementRecord[];
  conversations: ConversationRecord[];
  initialAgreementId?: string | null;
  initialConversationId?: string | null;
  onRefreshConversations: () => Promise<void>;
  onReportAnswer: (agreement: AgreementRecord | null) => void;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function ChatView({
  ownerId,
  agreements,
  conversations,
  initialAgreementId,
  initialConversationId,
  onRefreshConversations,
  onReportAnswer,
  onNotify,
}: ChatViewProps) {
  const [selectedAgreementId, setSelectedAgreementId] = useState<string>(
    initialAgreementId || agreements[0]?.id || '',
  );
  const [activeConvId, setActiveConvId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [pages, setPages] = useState<ExtractedPage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ open: boolean; page: number | null; quote: string }>({
    open: false,
    page: null,
    quote: '',
  });
  const endRef = useRef<HTMLDivElement>(null);

  const activeAgreement = agreements.find((a) => a.id === selectedAgreementId) || null;

  // Sync initial agreement when opened from My Agreements / Analysis
  useEffect(() => {
    if (initialConversationId) {
      const conv = conversations.find((c) => c.id === initialConversationId);
      if (conv) {
        setActiveConvId(conv.id);
        setSelectedAgreementId(conv.agreementId);
      }
    } else if (initialAgreementId) {
      setSelectedAgreementId(initialAgreementId);
    } else if (!selectedAgreementId && agreements[0]) {
      setSelectedAgreementId(agreements[0].id);
    }
  }, [initialAgreementId, initialConversationId, agreements, conversations, selectedAgreementId]);

  // Load pages whenever selected agreement changes
  useEffect(() => {
    if (!selectedAgreementId) {
      setPages([]);
      return;
    }
    let alive = true;
    getAgreementPages(ownerId, selectedAgreementId)
      .then((p) => {
        if (alive) setPages(p);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ownerId, selectedAgreementId]);

  // Load messages when active conversation changes
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    let alive = true;
    setLoadingThread(true);
    listConversationMessages(ownerId, activeConvId)
      .then((msgs) => {
        if (alive) setMessages(msgs);
      })
      .catch((err) => {
        onNotify(
          'error',
          'Could not load messages',
          err instanceof Error ? err.message : 'Please try again.',
        );
      })
      .finally(() => {
        if (alive) setLoadingThread(false);
      });
    return () => {
      alive = false;
    };
  }, [ownerId, activeConvId, onNotify]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleNewConversation = async () => {
    if (!activeAgreement) {
      onNotify('warning', 'Select an agreement', 'Upload or choose an agreement first.');
      return;
    }
    try {
      const convId = await createConversation({
        ownerId,
        agreementId: activeAgreement.id,
        agreementTitle: activeAgreement.agreementTitle || activeAgreement.fileName,
      });
      await onRefreshConversations();
      setActiveConvId(convId);
      setMessages([]);
    } catch (err) {
      onNotify('error', 'Failed to start chat', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSend = async (overrideText?: string) => {
    const question = (overrideText ?? input).trim();
    if (!question || sending) return;
    if (!activeAgreement) {
      onNotify('warning', 'Select an agreement first', 'Upload a document to chat with it.');
      return;
    }

    setSending(true);
    if (!overrideText) setInput('');

    try {
      // Ensure we have extracted pages loaded
      let activePages = pages;
      if (activePages.length === 0) {
        activePages = await getAgreementPages(ownerId, activeAgreement.id);
        setPages(activePages);
      }

      // Ensure we have an active conversation doc
      let convId = activeConvId;
      let existingCount = messages.length;
      const isFirstMessage = !convId || existingCount === 0;
      if (!convId) {
        convId = await createConversation({
          ownerId,
          agreementId: activeAgreement.id,
          agreementTitle: activeAgreement.agreementTitle || activeAgreement.fileName,
          title: question.slice(0, 80),
        });
        setActiveConvId(convId);
      }

      // Optimistic user message
      const userTempId = `temp-u-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        { id: userTempId, ownerId, role: 'user', content: question },
      ]);

      await appendChatMessage({
        ownerId,
        conversationId: convId,
        role: 'user',
        content: question,
        newMessageCount: existingCount + 1,
        titleUpdate: isFirstMessage ? question.slice(0, 80) : undefined,
      });

      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const reply = await askAgreementChat(question, activePages, historyPayload);

      const savedMsgId = await appendChatMessage({
        ownerId,
        conversationId: convId,
        role: 'assistant',
        content: reply.answer,
        citations: reply.citations,
        noEvidenceFound: reply.noEvidenceFound,
        newMessageCount: existingCount + 2,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: savedMsgId,
          ownerId,
          role: 'assistant',
          content: reply.answer,
          citations: reply.citations,
          noEvidenceFound: reply.noEvidenceFound,
        },
      ]);

      await onRefreshConversations();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to answer right now.';
      onNotify('error', 'Chat error', msg);
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = async () => {
    if (!activeConvId) return;
    try {
      await clearConversationMessages(ownerId, activeConvId);
      setMessages([]);
      await onRefreshConversations();
      onNotify('info', 'Conversation cleared');
    } catch (err) {
      onNotify('error', 'Clear failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDeleteConv = async (convId: string) => {
    try {
      await deleteConversation(ownerId, convId);
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
      await onRefreshConversations();
      onNotify('success', 'Conversation deleted');
    } catch (err) {
      onNotify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const copyMessage = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onNotify('warning', 'Copy failed');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[calc(100vh-140px)] panel-enter">
      {/* Left: Conversation History Sidebar */}
      <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden max-h-[calc(100vh-140px)]">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div>
            <label
              htmlFor="chat-agreement-select"
              className="block text-[11px] font-semibold text-slate-500 mb-1"
            >
              Active Agreement
            </label>
            <select
              id="chat-agreement-select"
              value={selectedAgreementId}
              onChange={(e) => {
                setSelectedAgreementId(e.target.value);
                setActiveConvId(null);
                setMessages([]);
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-[#0F1D3A] bg-white"
            >
              {agreements.length === 0 ? (
                <option value="">No agreements uploaded</option>
              ) : (
                agreements.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.agreementTitle || a.fileName}
                  </option>
                ))
              )}
            </select>
          </div>
          <button
            type="button"
            disabled={!activeAgreement}
            onClick={handleNewConversation}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#0F1D3A] text-white text-xs font-semibold hover:bg-[#18294F] disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Conversation
          </button>
        </div>

        <div className="flex-1 overflow-y-auto legal-scroll divide-y divide-slate-100">
          {conversations.length === 0 ? (
            <p className="p-4 text-xs text-slate-500 text-center">No saved chats yet.</p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                onClick={() => {
                  setActiveConvId(conv.id);
                  setSelectedAgreementId(conv.agreementId);
                }}
                className={`p-3.5 flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                  activeConvId === conv.id ? 'bg-[#F6F4FF]' : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0F1D3A] truncate">{conv.title}</p>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {conv.agreementTitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteConv(conv.id);
                  }}
                  className="text-slate-400 hover:text-red-600 p-1 shrink-0 cursor-pointer"
                  aria-label="Delete conversation"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Right: Ask My Agreement Chat Surface */}
      <section className="lg:col-span-9 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden max-h-[calc(100vh-140px)] min-h-[520px]">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#0F1D3A] truncate">Ask My Agreement</h2>
            <p className="text-xs text-slate-500 truncate">
              {activeAgreement
                ? `Grounded answers from: ${activeAgreement.agreementTitle || activeAgreement.fileName}`
                : 'Upload an agreement to start asking questions'}
            </p>
          </div>
          {activeConvId && messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <Eraser className="w-3.5 h-3.5" />
              Clear Chat
            </button>
          )}
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto legal-scroll p-5 space-y-5 bg-[#F8F9FC]">
          {loadingThread ? (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="w-6 h-6 animate-spin text-[#6250D6]" />
            </div>
          ) : messages.length === 0 ? (
            <div className="max-w-xl mx-auto py-8 text-center space-y-5">
              <div className="w-11 h-11 rounded-xl bg-[#F6F4FF] text-[#6250D6] flex items-center justify-center mx-auto">
                <MessageSquareText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#0F1D3A]">
                  Ask anything about your uploaded agreement
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Every supported answer cites the exact page and original text. If information is
                  not found in the document, I will tell you honestly.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={!activeAgreement}
                    onClick={() => handleSend(q)}
                    className="p-3 rounded-xl bg-white border border-slate-200 text-xs font-medium text-[#0F1D3A] hover:border-[#7C6AE6] hover:bg-[#F6F4FF] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl p-4 space-y-3 ${
                    msg.role === 'user'
                      ? 'bg-[#0F1D3A] text-white'
                      : 'bg-white border border-slate-200 text-[#0F1D3A]'
                  }`}
                >
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>

                  {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <p className="text-[11px] font-semibold text-slate-500">
                        Supporting Sources
                      </p>
                      {msg.citations.map((cit, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg bg-[#F6F4FF] border border-[#DDD6FE] p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-[#4F3EC2]">
                              {cit.pageNumber ? `Page ${cit.pageNumber}` : 'Page unavailable'} ·{' '}
                              {cit.sectionOrParagraph}
                              {cit.verified ? ' · Matched' : ''}
                            </p>
                            <p className="text-xs text-slate-700 italic mt-0.5 line-clamp-2">
                              “{cit.quote}”
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setViewer({ open: true, page: cit.pageNumber, quote: cit.quote })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#DDD6FE] text-[11px] font-medium text-[#4F3EC2] hover:bg-[#EDE9FE] shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            View Source
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.role === 'assistant' && (
                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => copyMessage(msg.content, msg.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-[#0F1D3A] cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        Copy answer
                      </button>
                      <button
                        type="button"
                        onClick={() => onReportAnswer(activeAgreement)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-600 cursor-pointer"
                      >
                        <Flag className="w-3 h-3" />
                        Report issue
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 inline-flex items-center gap-2 text-xs text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-[#6250D6]" />
                Searching agreement excerpts and verifying citations...
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-200 bg-white flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            disabled={!activeAgreement || sending}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              activeAgreement
                ? 'Ask a question about your uploaded agreement...'
                : 'Upload an agreement first...'
            }
            className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 text-sm text-[#0F1D3A] focus:outline-none focus:ring-2 focus:ring-[#6250D6]/20 focus:border-[#6250D6] disabled:bg-slate-50"
          />
          <button
            type="submit"
            disabled={!activeAgreement || sending || !input.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </section>

      <SourceViewerModal
        open={viewer.open}
        onClose={() => setViewer({ open: false, page: null, quote: '' })}
        documentTitle={activeAgreement?.agreementTitle || activeAgreement?.fileName || 'Document'}
        pages={pages}
        initialPage={viewer.page}
        highlightQuote={viewer.quote}
      />
    </div>
  );
}
