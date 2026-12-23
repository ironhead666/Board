/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
  ClipboardList,
  Eye,
  FileSpreadsheet,
  Globe,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { adminChatSocket } from './adminChatSocket';
import { apiFetch, setAuthToken } from './api';
import { ActionTrackerView } from './components/ActionTrackerView';
import { AdminChatView } from './components/AdminChatView';
import { AnalyticsDashboardView } from './components/AnalyticsDashboardView';
import { DailyMeetingView } from './components/DailyMeetingView';
import { ExcelImporterView } from './components/ExcelImporterView';
import { LoginView } from './components/LoginView';
import { ProductionPlanView } from './components/ProductionPlanView';
import { TVMonitorView } from './components/TVMonitorView';
import { UserManagementView } from './components/UserManagementView';
import { pickLang, translations } from './i18n';
import type { Language, UserProfile } from './types';

type ActiveModule =
  | 'daily-meeting'
  | 'analytics'
  | 'tv-monitor'
  | 'actions'
  | 'plan'
  | 'admin-chat'
  | 'importer'
  | 'users';
type ThemeMode = 'light' | 'dark';

export default function App() {
  const [lang, setLang] = useState<Language>('id');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem('tspm2_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);
  const [firstAdminEmail, setFirstAdminEmail] = useState('dwilpras@gmail.com');
  const [activeTab, setActiveTab] = useState<ActiveModule>('daily-meeting');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);

  const t = translations[lang];

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('tspm2_theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const status = await apiFetch<{
          needsAdminBootstrap: boolean;
          firstAdminEmail: string;
        }>('/api/auth/status');
        if (mounted) {
          setNeedsAdminBootstrap(status.needsAdminBootstrap);
          setFirstAdminEmail(status.firstAdminEmail);
        }
      } catch (err) {
        console.error('Failed to check auth status:', err);
      } finally {
        if (mounted) setBootLoading(false);
      }
    }
    init();
    return () => {
      mounted = false;
    };
  }, []);

  const handleAuthenticated = (loggedUser: UserProfile) => {
    setUser(loggedUser);
    setNeedsAdminBootstrap(false);
    setActiveTab('daily-meeting');
  };

  const handleLanguageChange = async (nextLang: Language) => {
    setLang(nextLang);
    if (user) {
      try {
        const res = await apiFetch<{ user: UserProfile }>('/api/auth/language', {
          method: 'PATCH',
          body: JSON.stringify({ lang: nextLang }),
        });
        setUser(res.user);
      } catch {
        // Keep client language toggle responsive
      }
    }
  };

  useEffect(() => {
    if (!user) {
      adminChatSocket.disconnect();
      setChatUnread(0);
      return;
    }

    let active = true;
    const refreshUnread = () => {
      apiFetch<{ unreadCount: number }>('/api/admin-chat/unread-count')
        .then((res) => {
          if (active) setChatUnread(res.unreadCount);
        })
        .catch(() => {
          // ignore transient errors
        });
    };

    refreshUnread();
    const unsub = adminChatSocket.subscribe((evt) => {
      if (
        evt.event === 'chat:ready' ||
        evt.event === 'chat:thread_created' ||
        evt.event === 'chat:message_created' ||
        evt.event === 'chat:thread_updated'
      ) {
        refreshUnread();
      }
    });
    adminChatSocket.connect();

    return () => {
      active = false;
      unsub();
    };
  }, [user]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    adminChatSocket.disconnect();
    setChatUnread(0);
    setAuthToken(null);
    setUser(null);
    setActiveTab('daily-meeting');
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-400">
        {t.loading}
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        needsAdminBootstrap={needsAdminBootstrap}
        firstAdminEmail={firstAdminEmail}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const navItems: Array<{
    id: ActiveModule;
    label: string;
    icon: React.FC<{ className?: string }>;
    visible: boolean;
    badge?: number;
  }> = [
    { id: 'daily-meeting', label: t.navDailyMeeting, icon: BarChart3, visible: true },
    {
      id: 'analytics',
      label: pickLang(lang, 'Analisa', 'Analytics', '분석'),
      icon: TrendingUp,
      visible: true,
    },
    { id: 'tv-monitor', label: t.navTvMonitor, icon: Monitor, visible: true },
    { id: 'actions', label: t.navActions, icon: CheckSquare, visible: true },
    { id: 'plan', label: t.navPlan, icon: ClipboardList, visible: true },
    {
      id: 'admin-chat',
      label: t.navAdminChat,
      icon: MessageSquare,
      visible: true,
      badge: chatUnread,
    },
    { id: 'importer', label: t.navImporter, icon: FileSpreadsheet, visible: user.role === 'Admin' },
    { id: 'users', label: t.navUsers, icon: Users, visible: user.role === 'Admin' },
  ];

  const visibleNavItems = navItems.filter((n) => n.visible);
  const currentNavLabel = visibleNavItems.find((n) => n.id === activeTab)?.label || t.navDailyMeeting;

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-16 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
        <div className="bg-white rounded-md px-2 py-1 border border-slate-200/80 dark:border-transparent shadow-sm shrink-0">
          <img
            src="/assets/aistudio/5._LOGO_KT_G_ce9f7e36.jpg"
            alt="KT&G"
            className="h-5 w-auto object-contain block"
          />
        </div>
        <span className="h-4 w-px bg-slate-300 dark:bg-slate-700 shrink-0" aria-hidden="true" />
        <span className="text-sm font-bold tracking-tight text-[#4e4c47] dark:text-slate-100 whitespace-nowrap truncate">
          {t.appTitle}
        </span>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm dark:bg-blue-500 dark:text-white'
                  : 'text-[#4e4c47] hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {item.badge && item.badge > 0 ? (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold font-mono flex items-center justify-center shrink-0">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{user.fullName}</div>
        <div className="text-slate-500 dark:text-slate-400 truncate">
          {user.role}
          {user.role === 'User PIC' && user.areas.length > 0 ? ` · ${user.areas.join(', ')}` : ''}
        </div>
      </div>
    </div>
  );

  if (activeTab === 'tv-monitor') {
    return (
      <TVMonitorView
        lang={lang}
        onChangeLang={handleLanguageChange}
        onExit={() => setActiveTab('daily-meeting')}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-slate-900 h-full border-r border-slate-200 dark:border-slate-800 relative z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-4 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent()}
          </div>
          <div className="flex-1 bg-slate-950/50 dark:bg-slate-950/75" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb — Controls */}
        <header className="relative h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="ktng-ribbon-bar h-[2.5px] w-full absolute top-0 left-0 right-0" aria-hidden="true" />
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              <span className="text-[#4e4c47] dark:text-slate-300 font-semibold">KT&amp;G</span>
              <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
              <span>TSPM-2</span>
              <span className="mx-2">/</span>
              <span className="text-slate-900 dark:text-slate-100 font-semibold">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('tv-monitor')}
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#4e4c47] hover:bg-[#3c3a36] dark:bg-blue-500 dark:hover:bg-blue-400 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.navTvMonitor}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              title={theme === 'dark' ? t.themeLight : t.themeDark}
              aria-label={theme === 'dark' ? t.themeLight : t.themeDark}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 dark:text-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600" />
              )}
              <span className="hidden md:inline">{theme === 'dark' ? t.themeLight : t.themeDark}</span>
            </button>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
              <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1" />
              <button
                type="button"
                onClick={() => handleLanguageChange('id')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                  lang === 'id'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                ID
              </button>
              <button
                type="button"
                onClick={() => handleLanguageChange('en')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                  lang === 'en'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleLanguageChange('ko')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                  lang === 'ko'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                KO
              </button>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {user.role === 'User View Only' && (
            <div className="px-4 py-2.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2">
              <Eye className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>{t.readOnlyBanner}</span>
            </div>
          )}

          {activeTab === 'daily-meeting' && (
            <DailyMeetingView lang={lang} user={user} onNavigateTab={(tab) => setActiveTab(tab)} />
          )}
          {activeTab === 'analytics' && (
            <AnalyticsDashboardView
              lang={lang}
              theme={theme}
              onOpenTv={() => setActiveTab('tv-monitor')}
            />
          )}
          {activeTab === 'actions' && <ActionTrackerView lang={lang} user={user} />}
          {activeTab === 'plan' && (
            <ProductionPlanView
              lang={lang}
              user={user}
              onActionCreated={() => setActiveTab('actions')}
            />
          )}
          {activeTab === 'admin-chat' && (
            <AdminChatView lang={lang} user={user} onUnreadChange={setChatUnread} />
          )}
          {activeTab === 'importer' && user.role === 'Admin' && <ExcelImporterView lang={lang} />}
          {activeTab === 'users' && user.role === 'Admin' && (
            <UserManagementView lang={lang} currentUser={user} />
          )}
        </main>
      </div>
    </div>
  );
}
