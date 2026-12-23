import React, { useState } from 'react';
import { Globe, Lock, Moon, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';
import { pickLang, translations } from '../i18n';
import type { Language, UserProfile } from '../types';

interface LoginViewProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  needsAdminBootstrap: boolean;
  firstAdminEmail: string;
  onAuthenticated: (user: UserProfile) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  needsAdminBootstrap,
  firstAdminEmail,
  onAuthenticated,
}) => {
  const t = translations[lang];

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [bootstrapUsername, setBootstrapUsername] = useState('admin');
  const [bootstrapName, setBootstrapName] = useState('Administrator');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({
          username: bootstrapUsername.trim(),
          email: null,
          password: bootstrapPassword,
          fullName: bootstrapName,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengaktifkan Admin');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password, preferredLang: lang }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Login gagal');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white dark:bg-slate-950 transition-colors relative">
      <div className="ktng-ribbon-bar h-1 w-full fixed top-0 left-0 right-0 z-40" aria-hidden="true" />
      {/* Left Auth Column */}
      <div className="lg:col-span-5 flex flex-col justify-between p-8 sm:p-12 lg:p-16 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-white rounded-md px-2.5 py-1.5 border border-slate-200/80 dark:border-transparent shadow-sm shrink-0">
              <img
                src="/assets/aistudio/5._LOGO_KT_G_ce9f7e36.jpg"
                alt="KT&G"
                className="h-6 w-auto object-contain block"
              />
            </div>
            <span className="h-5 w-px bg-slate-300 dark:bg-slate-700 shrink-0 hidden sm:block" aria-hidden="true" />
            <span className="text-base font-bold tracking-tight text-[#4e4c47] dark:text-slate-100 whitespace-nowrap hidden sm:inline">
              {t.appTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'dark' ? t.themeLight : t.themeDark}
              aria-label={theme === 'dark' ? t.themeLight : t.themeDark}
              className="p-2 text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 dark:text-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600" />
              )}
            </button>

            {/* Language Switcher on Login Page */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700" role="group" aria-label={t.langLabel}>
              <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1.5 mr-0.5" />
              <button
                type="button"
                onClick={() => onChangeLang('id')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  lang === 'id'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                ID
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  lang === 'en'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('ko')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  lang === 'ko'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                KO
              </button>
            </div>
          </div>
        </div>

        <div className="my-auto py-10 max-w-md w-full mx-auto">
          {needsAdminBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {pickLang(lang, 'Konfigurasi Awal Sistem', 'Initial System Setup', '초기 시스템 설정')}
                  </span>
                </div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                  {t.bootstrapTitle}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{t.bootstrapDesc}</p>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300">
                  {errorMessage}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {pickLang(lang, 'Username Admin', 'Admin Username', '관리자 아이디')}
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={bootstrapUsername}
                  onChange={(e) => setBootstrapUsername(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 dark:focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.bootstrapNameLabel}
                </label>
                <input
                  type="text"
                  required
                  value={bootstrapName}
                  onChange={(e) => setBootstrapName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 dark:focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.newPasswordLabel}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={bootstrapPassword}
                  onChange={(e) => setBootstrapPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 dark:focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#4e4c47] hover:bg-[#3b3935] dark:bg-blue-500 dark:hover:bg-blue-400 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                <UserCheck className="w-4 h-4" />
                <span>{submitting ? t.signingIn : t.bootstrapSubmit}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-5">
              <div className="space-y-2">
                <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                  {t.loginTitle}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{t.loginDesc}</p>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300">
                  {errorMessage}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.identifierLabel}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t.identifierPlaceholder}
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 dark:focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.passwordLabel}
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.passwordPlaceholder}
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 dark:focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
              >
                <Lock className="w-4 h-4" />
                <span>{submitting ? t.signingIn : t.signInBtn}</span>
              </button>

              <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                {pickLang(
                  lang,
                  'Lupa password? Hubungi Admin untuk reset password akun Anda.',
                  'Forgot password? Contact your Admin to reset your password.',
                  '비밀번호를 잊으셨나요? 관리자에게 비밀번호 재설정을 요청하세요.'
                )}
              </p>
            </form>
          )}
        </div>

        <div className="pt-6 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-4">
          <span>{t.adminManagedNote}</span>
          <span className="font-mono text-[#4e4c47] dark:text-slate-400 font-medium">KT&amp;G · TSPM-2</span>
        </div>
      </div>

      {/* Right Facility Visual Panel */}
      <div className="hidden lg:block lg:col-span-7 relative bg-[#16191e] overflow-hidden">
        <img
          src="/src/assets/images/login_facility_backdrop_1796698336887.jpg"
          alt="Precision automated manufacturing facility floor"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#12151a]/95 via-[#12151a]/40 to-[#0099d8]/15" />

        <div className="relative z-10 h-full flex flex-col justify-between p-14 text-white">
          <div className="flex justify-end">
            <div className="bg-white/95 backdrop-blur-sm rounded-lg px-4 py-2 shadow-lg">
              <img
                src="/assets/aistudio/5._LOGO_KT_G_ce9f7e36.jpg"
                alt="KT&G"
                className="h-7 w-auto object-contain block"
              />
            </div>
          </div>

          <div className="max-w-2xl">
            <div className="ktng-ribbon-bar h-1 w-24 rounded-full mb-5" aria-hidden="true" />
            <div className="text-xs font-medium text-[#78cef5] mb-3 tracking-wide">
              Cigarette · Filter · Primary · IPM
            </div>
          <h2 className="text-3xl font-bold tracking-tight leading-tight text-balance mb-4">
            {t.appSubtitle}
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            {pickLang(
              lang,
              'Pemantauan Volume Attainment per shift, OEE, Scan Rate tanpa pembulatan, target Reject Rate Filter per mesin, inspeksi IPM otomatis, Action Tracker terverifikasi Manager, serta Impor Excel dengan rollback.',
              'Shift-level Volume Attainment, OEE, unclipped Scan Rate monitoring, per-machine Filter Reject Rate targets, automated IPM beetle action triggers, Manager-verified Action Tracker, and rollback-safe Excel importing.',
              '교대별 생산 달성률(Volume Attainment), OEE, 원본 스캔율 모니터링, 설비별 필터 불량률 목표, 자동 IPM 해충 조치 등록, 관리자 검증 액션 트래커 및 롤백 지원 Excel 가져오기.'
            )}
          </p>
          </div>
        </div>
      </div>
    </div>
  );
};
