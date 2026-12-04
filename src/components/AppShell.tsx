import { type ReactNode, useEffect } from 'react';
import {
  LayoutDashboard,
  User,
  Users,
  Shield,
  Activity,
  Radio,
  Megaphone,
  Lock,
  LogOut,
  Menu,
  X,
  Bell,
  Search,
  ChevronDown,
  Lightbulb,
  LifeBuoy,
  CalendarDays,
  Music,
  Flag,
  Gavel,
  HandCoins,
  Phone,
  MessageSquare,
  ScrollText,
  Mic,
  RefreshCw,
  Flame,
  MessagesSquare,
  MessagesSquare as ForumIcon,
} from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { supabase } from '@/lib/supabase';
import { Logo } from '@/components/Logo';
import { Avatar, StatusDot } from '@/components/Status';
import { cn } from '@/lib/utils';
import type { PageId } from '@/types';
import { useState } from 'react';
import { isAdminLevel, roleMeta, hasPermission } from '@/lib/rbac';
import { roleIcon } from '@/lib/roleIcons';
import { NotificationsBell } from '@/components/NotificationsBell';
import { RoleBadges } from '@/components/RoleBadge';
import { useStreakHeartbeat } from '@/lib/streaks';

interface NavEntry {
  id: PageId;
  label: string;
  icon: ReactNode;
  group: 'member' | 'admin';
  section?: string;
  badge?: string;
}

const nav: NavEntry[] = [
  { id: 'forum', label: 'Home', icon: <ForumIcon className="h-4 w-4" />, group: 'member' },
  { id: 'dashboard', label: 'My Portal', icon: <LayoutDashboard className="h-4 w-4" />, group: 'member' },
  { id: 'profile', label: 'My Profile', icon: <User className="h-4 w-4" />, group: 'member' },
  { id: 'staff', label: 'Staff Directory', icon: <Shield className="h-4 w-4" />, group: 'member', section: 'Community' },
  { id: 'activity', label: 'Activity Center', icon: <Activity className="h-4 w-4" />, group: 'member', section: 'Community' },
  { id: 'rules', label: 'Community Rules', icon: <ScrollText className="h-4 w-4" />, group: 'member', section: 'Community' },
  { id: 'streaks', label: 'Streak Dashboard', icon: <Flame className="h-4 w-4" />, group: 'member', section: 'Community' },
  { id: 'messages', label: 'Messages', icon: <MessagesSquare className="h-4 w-4" />, group: 'member', section: 'Community' },
  { id: 'announcements', label: 'Announcements', icon: <Megaphone className="h-4 w-4" />, group: 'member', section: 'News & Events' },
  { id: 'events', label: 'Events', icon: <CalendarDays className="h-4 w-4" />, group: 'member', section: 'News & Events' },
  { id: 'radio', label: 'Community Radio', icon: <Music className="h-4 w-4" />, group: 'member', section: 'Live & Media' },
  { id: 'calls', label: 'Voice Rooms', icon: <Phone className="h-4 w-4" />, group: 'member', section: 'Live & Media' },
  { id: 'chat', label: 'General Chat', icon: <MessageSquare className="h-4 w-4" />, group: 'member', section: 'Live & Media' },
  { id: 'live-stage', label: 'Live Stage', icon: <Mic className="h-4 w-4" />, group: 'member', section: 'Live & Media' },
  { id: 'suggestions', label: 'Suggestions', icon: <Lightbulb className="h-4 w-4" />, group: 'member', section: 'Services' },
  { id: 'support', label: 'Support', icon: <LifeBuoy className="h-4 w-4" />, group: 'member', section: 'Services' },
  { id: 'loan-offers', label: 'Loan Offers', icon: <HandCoins className="h-4 w-4" />, group: 'member', section: 'Services' },
  { id: 'reports', label: 'Member Reports', icon: <Flag className="h-4 w-4" />, group: 'admin', section: 'Staff Room' },
  { id: 'complaints', label: 'Admin Complaints', icon: <Gavel className="h-4 w-4" />, group: 'admin', section: 'Staff Room' },
  { id: 'admin', label: 'Admin Dashboard', icon: <Lock className="h-4 w-4" />, group: 'admin', section: 'Staff Room' },
];

function FlameButton() {
  const { navigate } = useApp();
  const streak = useStreakHeartbeat();
  const active = (streak?.current_streak || 0) > 0;

  return (
    <button
      onClick={() => navigate('streaks')}
      title="Streak Dashboard"
      className="flex items-center gap-1 rounded-lg border border-white/5 bg-ink-900/60 px-2 py-2 transition-all hover:border-orange-500/40"
    >
      <span className={active ? 'animate-flame-flicker' : 'opacity-40'} aria-hidden="true">🔥</span>
      {active && streak && (
        <span className="hidden text-xs font-bold text-orange-300 sm:block">{streak.current_streak}</span>
      )}
    </button>
  );
}

function MessagesButton() {
  const { navigate } = useApp();
  const [hasUnread, setHasUnread] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) return;
      const userId = (await supabase.auth.getUser()).data.user?.id;
      if (!userId) return;
      const { data } = await supabase
        .from('conversation_receipts')
        .select('conversation_id, last_read_at');
      if (cancelled || !data) return;
      if (data.length === 0) return;
      const ids = data.map((r) => r.conversation_id);
      const { data: msgs } = await supabase
        .from('conversation_messages')
        .select('conversation_id, sender_id, created_at')
        .in('conversation_id', ids)
        .neq('sender_id', userId)
        .gt('created_at', new Date(0).toISOString())
        .order('created_at', { ascending: false })
        .limit(100);
      if (cancelled || !msgs) return;
      const byConv: Record<string, string> = {};
      for (const m of msgs) {
        if (!byConv[m.conversation_id]) byConv[m.conversation_id] = m.created_at;
      }
      const unread = data.some((r) => byConv[r.conversation_id] && byConv[r.conversation_id] > r.last_read_at);
      if (!cancelled) setHasUnread(unread);
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <button
      onClick={() => navigate('messages')}
      title="Messages"
      className="relative flex items-center justify-center rounded-lg border border-white/5 bg-ink-900/60 p-2 text-ink-300 transition-all hover:border-gold-500/30 hover:text-gold-400"
    >
      <MessagesSquare className="h-4 w-4" />
      {hasUnread && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500" />}
    </button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { page, navigate, logout, rbacRole, secondaryRole, profile } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const canSeeAdmin = isAdminLevel(rbacRole) || hasPermission(rbacRole, 'reports.view') || hasPermission(rbacRole, 'complaints.view_junior') || hasPermission(rbacRole, 'complaints.view_admin') || hasPermission(rbacRole, 'loans.offers');
  const visibleNav = nav.filter((n) => {
    if (n.group === 'member') {
      if (n.id === 'loan-offers' && !hasPermission(rbacRole, 'loans.offers') && !hasPermission(rbacRole, 'loans.view')) return false;
      return true;
    }
    if (n.group === 'admin') {
      if (n.id === 'reports' && !hasPermission(rbacRole, 'reports.view') && !hasPermission(rbacRole, 'reports.file')) return false;
      if (n.id === 'complaints' && !hasPermission(rbacRole, 'complaints.file') && !hasPermission(rbacRole, 'complaints.view_junior') && !hasPermission(rbacRole, 'complaints.view_admin')) return false;
      if (n.id === 'admin' && !canSeeAdmin) return false;
      return canSeeAdmin;
    }
    return false;
  });

  const SidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-gold-500/10 px-5">
        <button onClick={() => navigate('forum')} className="transition-transform hover:scale-[1.02]">
          <Logo size="sm" />
        </button>
        <button
          className="rounded-lg p-1.5 text-ink-300 hover:bg-white/5 hover:text-white lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 scrollbar-thin">
        {(() => {
          const sections: { label: string; entries: NavEntry[] }[] = [];
          for (const n of visibleNav) {
            const label = n.group === 'admin' ? 'Staff Room' : n.section || 'Overview';
            const last = sections[sections.length - 1];
            if (last && last.label === label) last.entries.push(n);
            else sections.push({ label, entries: [n] });
          }
          return sections.map((section, si) => (
            <div key={section.label} className={cn(si > 0 && 'mt-5')}>
              <div className="flex items-center gap-2 px-3 pb-2 pt-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-400">{section.label}</p>
                <span className="h-px flex-1 bg-gradient-to-r from-gold-500/20 to-transparent" />
              </div>
              <div className="space-y-0.5">
                {section.entries.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => {
                      navigate(n.id);
                      setMobileOpen(false);
                    }}
                    className={cn('nav-item w-full text-left', page === n.id && 'nav-item-active')}
                  >
                    <span className={cn(page === n.id ? 'text-gold-400' : 'text-ink-300')}>{n.icon}</span>
                    <span className="flex-1">{n.label}</span>
                    {n.badge && (
                      <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-300">
                        {n.badge}
                      </span>
                    )}
                    {page === n.id && <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-gold-500" />}
                  </button>
                ))}
              </div>
            </div>
          ));
        })()}
      </nav>

      <div className="border-t border-white/5 p-3">
        <div className="rounded-xl border border-gold-500/10 bg-ink-900/60 p-3 transition-all hover:border-gold-500/20">
          <div className="flex items-center gap-2.5">
            <Avatar initials={profile?.avatar_initials || 'LR'} accent={profile?.accent || '#d4a017'} status={(profile?.discord_status as 'online'|'idle'|'dnd'|'offline') || 'online'} size="sm" imageUrl={profile?.avatar_url} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-white">{profile?.handle || 'Member'}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                <RoleBadges primaryRole={rbacRole} secondaryRole={secondaryRole} size="xs" />
              </div>
            </div>
            <button onClick={logout} className="rounded-lg p-1.5 text-ink-300 transition-colors hover:bg-red-500/10 hover:text-red-400" title="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-gold-500/10 bg-ink-900/80 backdrop-blur-md lg:block">
        {SidebarContent}
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r border-white/5 bg-ink-900 shadow-2xl animate-fade-up">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-gold-500/10 bg-ink-950/85 px-3 backdrop-blur-md sm:h-16 sm:gap-3 sm:px-4 lg:px-8">
          <button
            className="rounded-lg p-2 text-ink-200 hover:bg-white/5 hover:text-white lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="hidden flex-1 items-center md:flex">
            <div className="relative max-w-xs">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input
                placeholder="Search members, announcements…"
                className="w-full rounded-lg border border-white/5 bg-ink-900/60 py-2 pl-9 pr-3 text-sm text-white placeholder:text-ink-400 focus:border-gold-500/40 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-1 items-center justify-end gap-2 md:flex-none">
            <button
              onClick={() => window.location.reload()}
              className="flex items-center justify-center rounded-lg border border-white/5 bg-ink-900/60 p-2 text-ink-300 transition-all hover:border-gold-500/30 hover:text-gold-400"
              title="Refresh page"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <NotificationsBell />
            <FlameButton />
            <MessagesButton />
            <button
              onClick={() => navigate('profile')}
              className="flex items-center gap-2 rounded-lg border border-white/5 bg-ink-900/60 p-1 pr-2 hover:border-gold-500/30"
            >
              <Avatar initials={profile?.avatar_initials || 'LR'} accent={profile?.accent || '#d4a017'} status="online" size="xs" imageUrl={profile?.avatar_url} />
              <ChevronDown className="hidden h-3.5 w-3.5 text-ink-300 sm:block" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-3 py-4 sm:px-5 sm:py-6 lg:px-8 lg:py-8">
          <div key={page} className="mx-auto w-full max-w-7xl animate-page-enter">{children}</div>
        </main>

        <footer className="border-t border-gold-500/10 px-4 py-5 text-center text-xs text-ink-400 lg:px-8">
          <p>
            <span className="font-display font-semibold uppercase tracking-wider text-gold-300">
              Live Russia Gaming
            </span>{' '}
            — One Community. One Identity. One Platform.
          </p>
          <p className="mt-1 text-ink-500">Live Russia Gaming Community Portal · Powered by Supabase.</p>
        </footer>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  icon,
  actions,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 overflow-hidden rounded-2xl border border-gold-500/15 bg-ink-850/80 shadow-panel">
      <div className="h-0.5 w-full bg-gold-gradient" />
      <div className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3.5">
          {icon && (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gold-500/25 bg-gold-500/10 text-gold-400">
              {icon}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold uppercase tracking-wide text-white sm:text-2xl">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-ink-300">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
