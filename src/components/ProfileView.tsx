import { useState, type FormEvent } from 'react';
import { Loader2, Save, ShieldCheck } from 'lucide-react';
import { saveUserProfile } from '../lib/db';
import {
  normalizeIndianMobile,
  validateFullName,
  validateIndianMobile,
  validateOptionalEmail,
} from '../lib/validation';
import type { LanguageCode, UserProfile } from '../lib/types';

interface ProfileViewProps {
  userProfile: UserProfile;
  isAdmin: boolean;
  onProfileUpdated: (profile: UserProfile) => void;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function ProfileView({
  userProfile,
  isAdmin,
  onProfileUpdated,
  onNotify,
}: ProfileViewProps) {
  const [fullName, setFullName] = useState(userProfile.fullName);
  const [mobile, setMobile] = useState(userProfile.mobileNumber.replace(/^\+91/, ''));
  const [email, setEmail] = useState(userProfile.email || '');
  const [language, setLanguage] = useState<LanguageCode>(userProfile.preferredLanguage || 'en');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ fullName?: string; mobile?: string; email?: string }>({});

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const nameErr = validateFullName(fullName);
    const mobileErr = validateIndianMobile(mobile);
    const emailErr = validateOptionalEmail(email);

    setErrors({
      ...(nameErr ? { fullName: nameErr } : {}),
      ...(mobileErr ? { mobile: mobileErr } : {}),
      ...(emailErr ? { email: emailErr } : {}),
    });
    if (nameErr || mobileErr || emailErr) return;

    const normalized = normalizeIndianMobile(mobile);
    if (!normalized) return;

    setSaving(true);
    try {
      await saveUserProfile({
        uid: userProfile.uid,
        fullName: fullName.trim(),
        mobileNumber: normalized,
        email: email.trim(),
        preferredLanguage: language,
        isNew: false,
      });
      onProfileUpdated({
        ...userProfile,
        fullName: fullName.trim(),
        mobileNumber: normalized,
        email: email.trim(),
        preferredLanguage: language,
      });
      onNotify('success', 'Profile updated', 'Your changes have been saved securely.');
    } catch (err) {
      onNotify('error', 'Update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6 panel-enter">
      <form
        onSubmit={handleSave}
        noValidate
        className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5"
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-[#0F1D3A]">Account Profile</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Private to your account. Never shared with other users.
            </p>
          </div>
          {isAdmin && (
            <span className="text-xs font-semibold text-[#6250D6]">Administrator</span>
          )}
        </div>

        <div>
          <label htmlFor="prof-name" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
            Full Name
          </label>
          <input
            id="prof-name"
            type="text"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (errors.fullName) setErrors((p) => ({ ...p, fullName: undefined }));
            }}
            className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-[#0F1D3A] ${
              errors.fullName ? 'border-red-400' : 'border-slate-300'
            }`}
          />
          {errors.fullName && <p className="mt-1 text-xs text-red-600">{errors.fullName}</p>}
        </div>

        <div>
          <label htmlFor="prof-mobile" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
            Indian Mobile Number
          </label>
          <div className="flex">
            <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 text-sm font-mono text-slate-600">
              +91
            </span>
            <input
              id="prof-mobile"
              type="tel"
              value={mobile}
              onChange={(e) => {
                setMobile(e.target.value);
                if (errors.mobile) setErrors((p) => ({ ...p, mobile: undefined }));
              }}
              className={`w-full px-3.5 py-2.5 rounded-r-lg border text-sm font-mono text-[#0F1D3A] ${
                errors.mobile ? 'border-red-400' : 'border-slate-300'
              }`}
            />
          </div>
          {errors.mobile && <p className="mt-1 text-xs text-red-600">{errors.mobile}</p>}
        </div>

        <div>
          <label htmlFor="prof-email" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
            Email Address <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="prof-email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
            }}
            className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-[#0F1D3A] ${
              errors.email ? 'border-red-400' : 'border-slate-300'
            }`}
          />
          {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email}</p>}
        </div>

        <div>
          <label htmlFor="prof-lang" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
            Default Explanation Language
          </label>
          <select
            id="prof-lang"
            value={language}
            onChange={(e) => setLanguage(e.target.value as LanguageCode)}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="en">English</option>
            <option value="te">Telugu (తెలుగు)</option>
            <option value="hi">Hindi (हिन्दी)</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 cursor-pointer"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save Changes
        </button>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#6250D6] shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 leading-relaxed space-y-1">
          <p className="font-semibold text-[#0F1D3A]">Privacy &amp; Responsible AI Safeguards</p>
          <p>
            Every agreement, extracted page, chat thread, and deadline is isolated to your
            authenticated user ID in Firestore. Original files are processed in memory and never
            stored publicly or used to train models. You can permanently delete any agreement from My
            Agreements at any time.
          </p>
        </div>
      </div>
    </div>
  );
}
