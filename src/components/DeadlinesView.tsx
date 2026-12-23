import { useMemo, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Bell,
  Info,
  X,
} from 'lucide-react';
import type { AgreementRecord, DeadlineRecord } from '../lib/types';
import { deleteDeadline, saveDeadline, updateDeadline } from '../lib/db';
import { daysUntilDate, parseIsoDateSafely } from '../lib/validation';

interface DeadlinesViewProps {
  ownerId: string;
  agreements: AgreementRecord[];
  deadlines: DeadlineRecord[];
  onRefreshData: () => Promise<void>;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function DeadlinesView({
  ownerId,
  agreements,
  deadlines,
  onRefreshData,
  onNotify,
}: DeadlinesViewProps) {
  const [viewMode, setViewMode] = useState<'timeline' | 'calendar'>('timeline');
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [modalOpen, setModalOpen] = useState(false);

  // New deadline form state
  const [agreementId, setAgreementId] = useState(agreements[0]?.id || '');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [category, setCategory] = useState<DeadlineRecord['category']>('renewal');
  const [description, setDescription] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderDays, setReminderDays] = useState(7);
  const [saving, setSaving] = useState(false);

  const enriched = useMemo(() => {
    return deadlines
      .map((d) => ({
        ...d,
        parsed: parseIsoDateSafely(d.date),
        daysLeft: daysUntilDate(d.date),
      }))
      .sort((a, b) => {
        if (a.daysLeft === null && b.daysLeft === null) return 0;
        if (a.daysLeft === null) return 1;
        if (b.daysLeft === null) return -1;
        return a.daysLeft - b.daysLeft;
      });
  }, [deadlines]);

  const upcomingCount = enriched.filter((d) => d.daysLeft !== null && d.daysLeft >= 0).length;
  const dueSoonCount = enriched.filter((d) => d.daysLeft !== null && d.daysLeft >= 0 && d.daysLeft <= 30).length;

  const calendarDays = useMemo(() => {
    const firstDay = new Date(cursor.year, cursor.month, 1).getDay();
    const totalDays = new Date(cursor.year, cursor.month + 1, 0).getDate();
    const cells: { day: number | null; items: typeof enriched }[] = [];
    for (let i = 0; i < firstDay; i++) cells.push({ day: null, items: [] });
    for (let d = 1; d <= totalDays; d++) {
      const items = enriched.filter(
        (item) =>
          item.parsed &&
          item.parsed.getFullYear() === cursor.year &&
          item.parsed.getMonth() === cursor.month &&
          item.parsed.getDate() === d,
      );
      cells.push({ day: d, items });
    }
    return cells;
  }, [cursor, enriched]);

  const handleToggleReminder = async (dl: DeadlineRecord) => {
    try {
      await updateDeadline(dl.id, { reminderEnabled: !dl.reminderEnabled });
      await onRefreshData();
      onNotify(
        'info',
        !dl.reminderEnabled ? 'In-app reminder enabled' : 'Reminder paused',
        'Preference saved to your account.',
      );
    } catch (err) {
      onNotify('error', 'Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleUpdateDays = async (dl: DeadlineRecord, days: number) => {
    try {
      await updateDeadline(dl.id, { reminderDaysBefore: days });
      await onRefreshData();
      onNotify('success', 'Reminder timing saved', `Notify ${days} days before deadline.`);
    } catch (err) {
      onNotify('error', 'Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDeadline(id);
      await onRefreshData();
      onNotify('success', 'Deadline removed');
    } catch (err) {
      onNotify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const target = agreements.find((a) => a.id === agreementId) || agreements[0];
    if (!target) {
      onNotify('warning', 'Upload an agreement first', 'Deadlines must be linked to an agreement.');
      return;
    }
    if (!title.trim() || !date.trim()) {
      onNotify('warning', 'Missing fields', 'Enter both a title and a date.');
      return;
    }
    setSaving(true);
    try {
      await saveDeadline({
        ownerId,
        agreementId: target.id,
        agreementTitle: target.agreementTitle || target.fileName,
        title: title.trim(),
        date: date.trim(),
        category,
        description: description.trim(),
        sourceRef: 'Added manually in Deadline Tracker',
        reminderEnabled,
        reminderDaysBefore: reminderDays,
      });
      await onRefreshData();
      setModalOpen(false);
      setTitle('');
      setDate('');
      setDescription('');
      onNotify('success', 'Deadline saved', 'Your reminder settings are stored in your account.');
    } catch (err) {
      onNotify('error', 'Could not save deadline', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 panel-enter">
      {/* Honest notification delivery note */}
      <div className="flex items-start gap-3 p-4 rounded-xl bg-[#F6F4FF] border border-[#DDD6FE] text-xs text-slate-700 leading-relaxed">
        <Info className="w-4 h-4 text-[#6250D6] shrink-0 mt-0.5" />
        <span>
          Reminder schedules are stored securely in Firestore for in-app countdown tracking. External
          email or SMS push delivery is not configured on this deployment, so no external reminder is
          claimed as delivered.
        </span>
      </div>

      {/* Summary + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <p className="text-xs text-slate-500">Tracked Deadlines</p>
            <p className="font-display text-2xl font-bold text-[#0F1D3A] tabular-nums">
              {deadlines.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Upcoming</p>
            <p className="font-display text-2xl font-bold text-[#0F1D3A] tabular-nums">
              {upcomingCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Due Within 30 Days</p>
            <p className="font-display text-2xl font-bold text-amber-600 tabular-nums">
              {dueSoonCount}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'timeline'
                  ? 'bg-white text-[#0F1D3A] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F1D3A]'
              }`}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-white text-[#0F1D3A] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F1D3A]'
              }`}
            >
              Calendar
            </button>
          </div>
          <button
            type="button"
            disabled={agreements.length === 0}
            onClick={() => {
              setAgreementId(agreements[0]?.id || '');
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6250D6] text-white text-xs font-semibold hover:bg-[#4F3EC2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Reminder
          </button>
        </div>
      </div>

      {viewMode === 'timeline' ? (
        <div className="space-y-3">
          {enriched.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <CalendarClock className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-[#0F1D3A]">No deadlines tracked yet</h3>
              <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                Start dates, expiry dates, renewal windows, and payment schedules are automatically
                extracted when you analyse an agreement—or add a custom reminder above.
              </p>
            </div>
          ) : (
            enriched.map((dl) => (
              <article
                key={dl.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="capitalize font-semibold text-[#6250D6]">{dl.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[#0F1D3A] font-medium">
                      {dl.date}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{dl.agreementTitle}</span>
                  </div>
                  <h4 className="text-sm font-semibold text-[#0F1D3A]">{dl.title}</h4>
                  {dl.description && (
                    <p className="text-xs text-slate-600 leading-relaxed">{dl.description}</p>
                  )}
                  {dl.sourceRef && (
                    <p className="text-[11px] text-slate-400">{dl.sourceRef}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {dl.daysLeft !== null && (
                    <span
                      className={`text-xs font-mono tabular-nums font-semibold ${
                        dl.daysLeft < 0
                          ? 'text-slate-400'
                          : dl.daysLeft <= 7
                            ? 'text-red-600'
                            : dl.daysLeft <= 30
                              ? 'text-amber-600'
                              : 'text-emerald-700'
                      }`}
                    >
                      {dl.daysLeft < 0
                        ? `${Math.abs(dl.daysLeft)}d ago`
                        : dl.daysLeft === 0
                          ? 'Due today'
                          : `${dl.daysLeft} days left`}
                    </span>
                  )}

                  <select
                    aria-label="Reminder lead time"
                    value={dl.reminderDaysBefore}
                    onChange={(e) => handleUpdateDays(dl, Number(e.target.value))}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 bg-white"
                  >
                    <option value={1}>1d before</option>
                    <option value={3}>3d before</option>
                    <option value={7}>7d before</option>
                    <option value={14}>14d before</option>
                    <option value={30}>30d before</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => handleToggleReminder(dl)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                      dl.reminderEnabled
                        ? 'bg-[#F6F4FF] border-[#DDD6FE] text-[#4F3EC2]'
                        : 'bg-white border-slate-200 text-slate-500'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                    {dl.reminderEnabled ? 'On' : 'Off'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(dl.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    aria-label="Delete deadline"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      ) : (
        /* Interactive Calendar Grid */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F1D3A]">
              {MONTH_NAMES[cursor.month]} {cursor.year}
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setCursor((c) =>
                    c.month === 0 ? { year: c.year - 1, month: 11 } : { ...c, month: c.month - 1 },
                  )
                }
                className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setCursor((c) =>
                    c.month === 11 ? { year: c.year + 1, month: 0 } : { ...c, month: c.month + 1 },
                  )
                }
                className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-slate-100 bg-[#F8F9FC] text-[11px] font-semibold text-slate-500 text-center">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {calendarDays.map((cell, idx) => (
              <div
                key={idx}
                className={`min-h-[88px] p-2 border-b border-r border-slate-100 ${
                  cell.day ? 'bg-white' : 'bg-slate-50/70'
                }`}
              >
                {cell.day && (
                  <>
                    <p className="text-xs font-mono tabular-nums text-slate-500 mb-1">
                      {cell.day}
                    </p>
                    <div className="space-y-1">
                      {cell.items.map((item) => (
                        <div
                          key={item.id}
                          className="text-[10px] font-medium bg-[#F6F4FF] text-[#4F3EC2] px-1.5 py-0.5 rounded truncate"
                          title={`${item.title} — ${item.agreementTitle}`}
                        >
                          {item.title}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Custom Reminder Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0A1429]/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full shadow-xl space-y-4 panel-enter"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F1D3A]">Add Custom Deadline</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-[#0F1D3A] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1D3A] mb-1">Agreement</label>
              <select
                value={agreementId}
                onChange={(e) => setAgreementId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {agreements.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.agreementTitle || a.fileName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1D3A] mb-1">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Give renewal notice to landlord"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F1D3A] mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1D3A] mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DeadlineRecord['category'])}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="renewal">Renewal</option>
                  <option value="end">Expiry / End</option>
                  <option value="payment">Payment</option>
                  <option value="notice">Notice Period</option>
                  <option value="start">Start Date</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1D3A] mb-1">
                Notes (optional)
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                />
                Enable in-app reminder
              </label>
              <select
                value={reminderDays}
                onChange={(e) => setReminderDays(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                <option value={1}>1 day before</option>
                <option value={7}>7 days before</option>
                <option value={14}>14 days before</option>
                <option value={30}>30 days before</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#6250D6] text-white text-xs font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Deadline'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
