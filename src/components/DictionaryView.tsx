import { useState, type FormEvent } from 'react';
import { BookOpen, Loader2, Search, Sparkles } from 'lucide-react';
import { CORE_LEGAL_DICTIONARY } from '../data/legalDictionary';
import { lookupTermWithAI } from '../lib/api';
import type { LegalDictionaryEntry } from '../lib/types';

interface DictionaryViewProps {
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function DictionaryView({ onNotify }: DictionaryViewProps) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<LegalDictionaryEntry>(CORE_LEGAL_DICTIONARY[0]);
  const [customEntries, setCustomEntries] = useState<LegalDictionaryEntry[]>([]);
  const [lookingUp, setLookingUp] = useState(false);

  const allEntries = [...customEntries, ...CORE_LEGAL_DICTIONARY];
  const filtered = allEntries.filter((entry) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.term.toLowerCase().includes(q) ||
      entry.simpleDefinition.toLowerCase().includes(q)
    );
  });

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    const term = query.trim();
    if (term.length < 2) return;

    const existing = allEntries.find((x) => x.term.toLowerCase() === term.toLowerCase());
    if (existing) {
      setSelected(existing);
      return;
    }

    setLookingUp(true);
    try {
      const entry = await lookupTermWithAI(term);
      setCustomEntries((prev) => [entry, ...prev]);
      setSelected(entry);
      onNotify('success', 'Definition found', `Added "${entry.term}" in English, Telugu, and Hindi.`);
    } catch (err) {
      onNotify(
        'error',
        'Lookup failed',
        err instanceof Error ? err.message : 'Unable to fetch term definition.',
      );
    } finally {
      setLookingUp(false);
    }
  };

  return (
    <div className="space-y-6 panel-enter">
      {/* Search Bar */}
      <form
        onSubmit={handleLookup}
        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any legal word (e.g., Indemnity, Sublease, Escrow, Force Majeure)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm text-[#0F1D3A] focus:outline-none focus:ring-2 focus:ring-[#6250D6]/20 focus:border-[#6250D6]"
          />
        </div>
        <button
          type="submit"
          disabled={lookingUp || query.trim().length < 2}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
        >
          {lookingUp ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Looking up...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Define with AI
            </>
          )}
        </button>
      </form>

      {/* Master-Detail Dictionary Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100">
            <h2 className="text-xs font-semibold text-slate-500">
              Legal Terms ({filtered.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto legal-scroll">
            {filtered.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                No curated match for “{query}”. Click <strong>Define with AI</strong> above to look it up
                in English, Telugu, and Hindi.
              </div>
            ) : (
              filtered.map((entry) => (
                <button
                  key={entry.term}
                  type="button"
                  onClick={() => setSelected(entry)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    selected.term === entry.term ? 'bg-[#F6F4FF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#0F1D3A]">{entry.term}</p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{entry.simpleDefinition}</p>
                </button>
              ))
            )}
          </div>
        </div>

        <article className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-xl bg-[#F6F4FF] text-[#6250D6] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500">Legal Dictionary Entry</p>
              <h3 className="font-display text-2xl font-bold text-[#0F1D3A] mt-0.5">
                {selected.term}
              </h3>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-slate-500 mb-1.5">Simple Definition</h4>
            <p className="text-base text-[#0F1D3A] leading-relaxed">{selected.simpleDefinition}</p>
          </div>

          <div className="bg-[#F8F9FC] border border-slate-200 rounded-xl p-4">
            <h4 className="text-xs font-semibold text-[#0F1D3A] mb-1">Everyday Example</h4>
            <p className="text-sm text-slate-700 leading-relaxed">{selected.everydayExample}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#DDD6FE] bg-[#F6F4FF]/60 p-4">
              <h4 className="text-xs font-semibold text-[#4F3EC2] mb-1.5">Telugu (తెలుగు)</h4>
              <p className="text-sm text-[#0F1D3A] leading-relaxed">
                {selected.teluguExplanation}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h4 className="text-xs font-semibold text-[#0F1D3A] mb-1.5">Hindi (हिन्दी)</h4>
              <p className="text-sm text-slate-800 leading-relaxed">{selected.hindiExplanation}</p>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}
