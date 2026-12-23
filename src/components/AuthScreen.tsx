import { useEffect, useState, type FormEvent } from 'react';
import {
  ShieldCheck,
  ArrowRight,
  Loader2,
  LogOut,
  CheckCircle2,
  Info,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import { signInWithPopup, signInWithRedirect, signOut } from 'firebase/auth';
import {
  auth,
  ensureAuthPersistence,
  formatFirebaseAuthError,
  googleProvider,
  isRunningInIframe,
} from '../lib/firebase';
import {
  normalizeIndianMobile,
  validateFullName,
  validateIndianMobile,
  validateOptionalEmail,
} from '../lib/validation';
import { saveUserProfile } from '../lib/db';
import type { LanguageCode, UserProfile } from '../lib/types';

interface AuthScreenProps {
  /** Non-null when Google user is authenticated but needs to finish profile registration */
  pendingGoogleUser: { uid: string; displayName: string; email: string } | null;
  initialAuthError?: string;
  profileError?: string;
  onRetryProfileLoad?: () => void;
  onProfileCompleted: (profile: UserProfile) => void;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function AuthScreen({
  pendingGoogleUser,
  initialAuthError = '',
  profileError = '',
  onRetryProfileLoad,
  onProfileCompleted,
  onNotify,
}: AuthScreenProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [authError, setAuthError] = useState(initialAuthError);
  const [showRedirectOption, setShowRedirectOption] = useState(false);
  const inIframe = isRunningInIframe();

  // Registration form fields
  const [fullName, setFullName] = useState(pendingGoogleUser?.displayName || '');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState(pendingGoogleUser?.email || '');
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    mobile?: string;
    email?: string;
  }>({});

  // Sync Google profile details whenever pendingGoogleUser arrives after sign-in
  useEffect(() => {
    if (pendingGoogleUser) {
      setFullName((prev) => prev || pendingGoogleUser.displayName || '');
      setEmail((prev) => prev || pendingGoogleUser.email || '');
      setAuthError('');
    }
  }, [pendingGoogleUser]);

  useEffect(() => {
    if (initialAuthError) setAuthError(initialAuthError);
  }, [initialAuthError]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await ensureAuthPersistence();
      await signInWithPopup(auth, googleProvider);
      onNotify('success', 'Signed in securely', 'Welcome to LegalEase AI.');
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setAuthError(formatted.message);
      if (formatted.suggestRedirect) {
        setShowRedirectOption(true);
      }
      if (
        formatted.code !== 'auth/popup-closed-by-user' &&
        formatted.code !== 'auth/cancelled-popup-request'
      ) {
        onNotify('error', 'Sign-in issue', formatted.message);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleRedirectSignIn = async () => {
    setAuthError('');
    setRedirecting(true);
    try {
      await ensureAuthPersistence();
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setAuthError(formatted.message);
      setRedirecting(false);
    }
  };

  const handleCompleteRegistration = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingGoogleUser) return;

    const nameErr = validateFullName(fullName);
    const mobileErr = validateIndianMobile(mobile);
    const emailErr = validateOptionalEmail(email);

    setFieldErrors({
      ...(nameErr ? { fullName: nameErr } : {}),
      ...(mobileErr ? { mobile: mobileErr } : {}),
      ...(emailErr ? { email: emailErr } : {}),
    });
    if (nameErr || mobileErr || emailErr) return;

    const normalized = normalizeIndianMobile(mobile);
    if (!normalized) return;

    setSaving(true);
    setAuthError('');
    try {
      await saveUserProfile({
        uid: pendingGoogleUser.uid,
        fullName: fullName.trim(),
        mobileNumber: normalized,
        email: email.trim() || pendingGoogleUser.email || '',
        preferredLanguage: language,
      });
      onProfileCompleted({
        uid: pendingGoogleUser.uid,
        fullName: fullName.trim(),
        mobileNumber: normalized,
        email: email.trim() || pendingGoogleUser.email || '',
        preferredLanguage: language,
      });
      onNotify('success', 'Profile saved', `Welcome aboard, ${fullName.trim()}.`);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Failed to save your profile.';
      let friendly = raw;
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.error) friendly = String(parsed.error);
      } catch {
        // Keep plain string
      }
      setAuthError(friendly);
      onNotify('error', 'Could not save profile', friendly);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-white grid grid-cols-1 lg:grid-cols-2 items-stretch">
      {/* Left: Editorial Hero Photo Panel */}
      <div className="relative hidden lg:flex flex-col justify-between bg-[#0F1D3A] overflow-hidden p-12 text-white">
        <img
          src="/src/assets/images/auth_legal_hero_1798003568151.jpg"
          alt="Sunlit modern legal study with navy bound agreements"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A1429] via-[#0F1D3A]/65 to-[#0F1D3A]/45" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#7C6AE6] flex items-center justify-center text-white">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
            LegalEase AI
          </span>
        </div>

        <div className="relative z-10 max-w-lg">
          <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-white">
            Understand Every Agreement. Protect Your Decisions.
          </h1>
          <p className="mt-4 text-base text-slate-200 leading-relaxed">
            Upload contracts, verify whether they resemble legal agreements, inspect exact
            page-cited explanations, and translate dense clauses into plain English, Telugu, or Hindi.
          </p>
          <div className="mt-8 pt-6 border-t border-white/15 grid grid-cols-3 gap-6 text-sm">
            <div>
              <p className="font-semibold text-white">Source Citations</p>
              <p className="text-xs text-slate-300 mt-1">Exact page & clause highlights</p>
            </div>
            <div>
              <p className="font-semibold text-white">3 Languages</p>
              <p className="text-xs text-slate-300 mt-1">English, Telugu & Hindi</p>
            </div>
            <div>
              <p className="font-semibold text-white">Private Vault</p>
              <p className="text-xs text-slate-300 mt-1">Isolated per account</p>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-300/80">
          Informational document analysis only — not a substitute for professional legal counsel.
        </p>
      </div>

      {/* Right: Auth / Onboarding Form */}
      <div className="flex items-center justify-center p-6 sm:p-12 bg-[#F6F7FB]">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8 shadow-xs">
          {/* Mobile Brand Mark */}
          <div className="flex lg:hidden items-center gap-2.5 mb-8">
            <div className="w-8 h-8 rounded-lg bg-[#6250D6] flex items-center justify-center text-white">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-bold text-[#0F1D3A]">LegalEase AI</span>
          </div>

          {!pendingGoogleUser ? (
            <div>
              <h2 className="text-2xl font-bold text-[#0F1D3A] tracking-tight">
                Sign in to your workspace
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Access your uploaded agreements, source-cited Q&amp;A history, deadline tracker, and
                multilingual explanations.
              </p>

              {authError && (
                <div className="mt-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn || redirecting}
                className="mt-6 w-full flex items-center justify-center gap-3 px-5 py-3 rounded-xl bg-[#0F1D3A] text-white text-sm font-semibold hover:bg-[#18294F] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {signingIn ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#FFFFFF"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                    Continue with Google
                  </>
                )}
              </button>

              {(!inIframe || showRedirectOption) && (
                <button
                  type="button"
                  onClick={handleRedirectSignIn}
                  disabled={signingIn || redirecting}
                  className="mt-2.5 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-[#0F1D3A] text-xs font-semibold hover:bg-slate-50 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {redirecting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Redirecting to Google...
                    </>
                  ) : (
                    <>
                      <ExternalLink className="w-3.5 h-3.5" />
                      Sign in with Redirect Instead
                    </>
                  )}
                </button>
              )}

              {inIframe && showRedirectOption && (
                <p className="mt-2.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
                  Embedded previews can block Google pop-ups. If redirect does not open inside the
                  frame, open the app directly in its own browser tab and sign in there.
                </p>
              )}

              <div className="mt-6 pt-5 border-t border-slate-100 space-y-2.5 text-xs text-slate-600">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#6250D6] shrink-0 mt-0.5" />
                  <span>New users complete registration with Full Name and Indian Mobile Number right after sign-in.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    SMS OTP verification is not currently configured on this deployment. Accounts are
                    verified through Google Sign-In instead; we never simulate OTP delivery.
                  </span>
                </div>
              </div>
            </div>
          ) : profileError ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-[#0F1D3A] tracking-tight">
                  Signed in — couldn&apos;t load your profile
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Your Google session is active, but reading your saved profile from the database
                  failed temporarily.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed break-words">
                {profileError}
              </div>
              <div className="flex items-center gap-3">
                {onRetryProfileLoad && (
                  <button
                    type="button"
                    onClick={onRetryProfileLoad}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Retry Loading Profile
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCompleteRegistration} noValidate>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold text-[#0F1D3A] tracking-tight">
                    Complete your profile
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Enter your name and Indian mobile number to finish setting up LegalEase AI.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="text-xs text-slate-500 hover:text-[#0F1D3A] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Switch
                </button>
              </div>

              {authError && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError}
                </div>
              )}

              <div className="mt-6 space-y-4">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: undefined }));
                    }}
                    placeholder="e.g., Ananya Rao"
                    className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-[#0F1D3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6] ${
                      fieldErrors.fullName ? 'border-red-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.fullName && (
                    <p className="mt-1 text-xs text-red-600">{fieldErrors.fullName}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-mobile" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
                    Indian Mobile Number <span className="text-red-500">*</span>
                  </label>
                  <div className="flex">
                    <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 text-sm font-mono text-slate-600">
                      +91
                    </span>
                    <input
                      id="reg-mobile"
                      type="tel"
                      required
                      value={mobile}
                      onChange={(e) => {
                        setMobile(e.target.value);
                        if (fieldErrors.mobile) setFieldErrors((p) => ({ ...p, mobile: undefined }));
                      }}
                      placeholder="9876543210"
                      className={`w-full px-3.5 py-2.5 rounded-r-lg border text-sm font-mono text-[#0F1D3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6] ${
                        fieldErrors.mobile ? 'border-red-400' : 'border-slate-300'
                      }`}
                    />
                  </div>
                  {fieldErrors.mobile && (
                    <p className="mt-1 text-xs text-red-600">{fieldErrors.mobile}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
                    Email Address <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
                    }}
                    placeholder="name@example.com"
                    className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-[#0F1D3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6] ${
                      fieldErrors.email ? 'border-red-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.email && (
                    <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-lang" className="block text-xs font-semibold text-[#0F1D3A] mb-1.5">
                    Preferred Explanation Language
                  </label>
                  <select
                    id="reg-lang"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-[#0F1D3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6]"
                  >
                    <option value="en">English</option>
                    <option value="te">Telugu (తెలుగు)</option>
                    <option value="hi">Hindi (हिन्दी)</option>
                  </select>
                </div>
              </div>

              <div className="mt-4 p-3 rounded-lg bg-[#F6F4FF] border border-[#DDD6FE] text-xs text-slate-700 leading-relaxed">
                SMS OTP verification is not configured on this server. Your mobile number is saved securely
                to your profile without claiming an OTP was sent.
              </div>

              <button
                type="submit"
                disabled={saving}
                className="mt-5 w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving profile...
                  </>
                ) : (
                  <>
                    Enter Dashboard
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
