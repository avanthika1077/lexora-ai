import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  FileSearch,
  Info,
  Loader2,
  Lock,
  Phone,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { loginWithMobile, registerWithMobile } from '../lib/api';
import {
  normalizeIndianMobile,
  validateFullName,
  validateIndianMobile,
  validateOptionalEmail,
} from '../lib/validation';
import type { LanguageCode, UserProfile } from '../lib/types';

type AuthMode = 'login' | 'register';

interface AuthScreenProps {
  onAuthenticated: (session: { token: string; user: UserProfile; isAdmin: boolean }) => void;
  onNotify: (kind: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function AuthScreen({ onAuthenticated, onNotify }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');

  // Shared fields
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  // Registration-only fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [language, setLanguage] = useState<LanguageCode>('en');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    mobile?: string;
    pin?: string;
    email?: string;
  }>({});

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setFormError('');
    setFieldErrors({});
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const mobileErr = validateIndianMobile(mobile);
    const pinErr = pin.length < 4 ? 'Enter your personal PIN (at least 4 characters).' : null;

    setFieldErrors({
      ...(mobileErr ? { mobile: mobileErr } : {}),
      ...(pinErr ? { pin: pinErr } : {}),
    });
    if (mobileErr || pinErr) return;

    const normalized = normalizeIndianMobile(mobile);
    if (!normalized) return;

    setSubmitting(true);
    try {
      const session = await loginWithMobile({ mobileNumber: normalized, pin });
      onAuthenticated(session);
      onNotify('success', `Welcome back, ${session.user.fullName.split(' ')[0]}`, 'You are signed in securely.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in. Please try again.';
      setFormError(msg);
      onNotify('error', 'Sign-in failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const nameErr = validateFullName(fullName);
    const mobileErr = validateIndianMobile(mobile);
    const emailErr = validateOptionalEmail(email);
    const pinErr =
      pin.length < 4
        ? 'Create a personal PIN of at least 4 characters.'
        : pin.length > 32
          ? 'PIN must be 32 characters or fewer.'
          : null;

    setFieldErrors({
      ...(nameErr ? { fullName: nameErr } : {}),
      ...(mobileErr ? { mobile: mobileErr } : {}),
      ...(emailErr ? { email: emailErr } : {}),
      ...(pinErr ? { pin: pinErr } : {}),
    });
    if (nameErr || mobileErr || emailErr || pinErr) return;

    const normalized = normalizeIndianMobile(mobile);
    if (!normalized) return;

    setSubmitting(true);
    try {
      const session = await registerWithMobile({
        fullName: fullName.trim(),
        mobileNumber: normalized,
        pin,
        email: email.trim(),
        preferredLanguage: language,
      });
      onAuthenticated(session);
      onNotify(
        'success',
        'Account created',
        `Welcome to LegalEase AI, ${session.user.fullName.split(' ')[0]}.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create your account. Please try again.';
      setFormError(msg);
      onNotify('error', 'Registration failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F6F7FB]">
      {/* Left Brand / Hero Panel */}
      <aside className="relative lg:w-[48%] xl:w-[46%] min-h-[260px] lg:min-h-screen flex flex-col justify-between p-8 sm:p-12 text-white overflow-hidden bg-[#0F1D3A]">
        <img
          src="/src/assets/images/auth_legal_hero_1798003568151.jpg"
          alt="LegalEase AI workspace"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#0F1D3A]/95 via-[#18294F]/88 to-[#2F2566]/85" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#6250D6] flex items-center justify-center shadow-lg shadow-[#6250D6]/30">
            <Scale className="w-5 h-5 text-white" />
          </div>
          <div>
            <span className="font-heading text-xl font-bold tracking-tight block leading-none">
              LegalEase AI
            </span>
            <span className="text-[11px] text-[#C8BEFF] tracking-wide">
              Document Intelligence Platform
            </span>
          </div>
        </div>

        <div className="relative z-10 my-8 lg:my-0 max-w-lg space-y-5">
          <h1 className="font-heading text-3xl sm:text-4xl font-bold leading-tight tracking-tight">
            Understand Every Agreement.{' '}
            <span className="text-[#C8BEFF]">Protect Your Decisions.</span>
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
            Upload contracts, scanned agreements, or legal notices to verify document structure,
            spot hidden obligations, and ask questions backed by exact source citations.
          </p>

          <div className="hidden sm:grid grid-cols-1 gap-3 pt-2">
            <div className="flex items-start gap-3 text-sm text-slate-100">
              <FileSearch className="w-4 h-4 text-[#C8BEFF] shrink-0 mt-0.5" />
              <span>Source-cited answers linked to exact pages and original clauses.</span>
            </div>
            <div className="flex items-start gap-3 text-sm text-slate-100">
              <ShieldCheck className="w-4 h-4 text-[#C8BEFF] shrink-0 mt-0.5" />
              <span>Simple explanations in English, Telugu, and Hindi for every clause.</span>
            </div>
            <div className="flex items-start gap-3 text-sm text-slate-100">
              <Phone className="w-4 h-4 text-[#C8BEFF] shrink-0 mt-0.5" />
              <span>Quick mobile number access with no external account required.</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 hidden lg:flex items-center justify-between text-xs text-slate-300 border-t border-white/15 pt-5">
          <span>Not legal advice — designed to help you read and prepare smarter questions.</span>
        </div>
      </aside>

      {/* Right Phone Login & Registration Panel */}
      <main className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-[440px] panel-enter">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
            {/* Heading */}
            <div className="space-y-1.5">
              <h2 className="font-heading text-2xl font-bold text-[#0F1D3A]">
                {mode === 'login' ? 'Sign in with Phone Number' : 'Create Your Account'}
              </h2>
              <p className="text-sm text-slate-500">
                {mode === 'login'
                  ? 'Enter your Indian mobile number and personal PIN to open your workspace.'
                  : 'Register in seconds using your name, mobile number, and a personal PIN.'}
              </p>
            </div>

            {/* Segmented Mode Tabs */}
            <div
              role="tablist"
              aria-label="Account access mode"
              className="grid grid-cols-2 p-1 rounded-xl bg-[#F2F4F9] border border-slate-200"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`py-2 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-[#0F1D3A] shadow-xs'
                    : 'text-slate-500 hover:text-[#0F1D3A]'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={`py-2 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white text-[#0F1D3A] shadow-xs'
                    : 'text-slate-500 hover:text-[#0F1D3A]'
                }`}
              >
                Create Account
              </button>
            </div>

            {/* Form-level error banner */}
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{formError}</span>
              </div>
            )}

            <form
              onSubmit={mode === 'login' ? handleLogin : handleRegister}
              noValidate
              className="space-y-4"
            >
              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    placeholder="e.g., Priya Sharma"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.fullName) {
                        setFieldErrors((p) => ({ ...p, fullName: undefined }));
                      }
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-[#0F1D3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6] transition-colors ${
                      fieldErrors.fullName ? 'border-red-400 bg-red-50/30' : 'border-slate-300 bg-white'
                    }`}
                  />
                  {fieldErrors.fullName && (
                    <p className="mt-1 text-xs text-red-600">{fieldErrors.fullName}</p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-mobile"
                  className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
                >
                  Indian Mobile Number
                </label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 text-sm font-mono font-medium text-slate-600">
                    +91
                  </span>
                  <input
                    id="auth-mobile"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="9876543210"
                    maxLength={14}
                    value={mobile}
                    onChange={(e) => {
                      setMobile(e.target.value);
                      if (fieldErrors.mobile) {
                        setFieldErrors((p) => ({ ...p, mobile: undefined }));
                      }
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-r-lg border text-sm font-mono text-[#0F1D3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6] transition-colors ${
                      fieldErrors.mobile ? 'border-red-400 bg-red-50/30' : 'border-slate-300 bg-white'
                    }`}
                  />
                </div>
                {fieldErrors.mobile && (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.mobile}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="auth-pin"
                  className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
                >
                  {mode === 'login' ? 'Personal PIN' : 'Create Personal PIN'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-pin"
                    type={showPin ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    placeholder={mode === 'login' ? 'Enter your PIN' : 'At least 4 characters'}
                    maxLength={32}
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value);
                      if (fieldErrors.pin) {
                        setFieldErrors((p) => ({ ...p, pin: undefined }));
                      }
                    }}
                    className={`w-full pl-9 pr-10 py-2.5 rounded-lg border text-sm text-[#0F1D3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6] transition-colors ${
                      fieldErrors.pin ? 'border-red-400 bg-red-50/30' : 'border-slate-300 bg-white'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#0F1D3A] cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.pin && (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.pin}</p>
                )}
              </div>

              {mode === 'register' && (
                <>
                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
                    >
                      Email Address{' '}
                      <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      placeholder="name@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (fieldErrors.email) {
                          setFieldErrors((p) => ({ ...p, email: undefined }));
                        }
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-[#0F1D3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6] transition-colors ${
                        fieldErrors.email ? 'border-red-400 bg-red-50/30' : 'border-slate-300 bg-white'
                      }`}
                    />
                    {fieldErrors.email && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="auth-language"
                      className="block text-xs font-semibold text-[#0F1D3A] mb-1.5"
                    >
                      Preferred Explanation Language
                    </label>
                    <select
                      id="auth-language"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-[#0F1D3A] focus:outline-none focus:ring-2 focus:ring-[#6250D6]/25 focus:border-[#6250D6]"
                    >
                      <option value="en">English</option>
                      <option value="te">Telugu (తెలుగు)</option>
                      <option value="hi">Hindi (हिन्दी)</option>
                    </select>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#6250D6] text-white text-sm font-semibold hover:bg-[#4F3EC2] disabled:opacity-60 transition-colors cursor-pointer shadow-sm shadow-[#6250D6]/20"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {mode === 'login' ? 'Signing in...' : 'Creating account...'}
                  </>
                ) : (
                  <>
                    {mode === 'login' ? 'Sign In' : 'Create Account & Enter'}
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Footer switch link */}
            <div className="text-center text-xs text-slate-600 pt-1">
              {mode === 'login' ? (
                <>
                  New to LegalEase AI?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-semibold text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already registered?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-semibold text-[#6250D6] hover:text-[#4F3EC2] cursor-pointer"
                  >
                    Sign in with your mobile number
                  </button>
                </>
              )}
            </div>

            {/* Honest security & OTP disclosure */}
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#F6F4FF] border border-[#E5DFFF] text-[11px] leading-relaxed text-slate-600">
              <Info className="w-3.5 h-3.5 text-[#6250D6] shrink-0 mt-0.5" />
              <span>
                No external account required. SMS OTP is not configured on this deployment, so your
                account is protected with your mobile number and personal PIN (stored securely as a
                salted hash).
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
