import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/store/AppContext';
import { isAdminLevel, hasPermission } from '@/lib/rbac';
import type { RbacRole } from '@/lib/rbac';

export interface ForumSection {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  display_order: number;
  is_locked: boolean;
  lock_reason: string;
  created_at: string;
}

export type ThreadCategory =
  | 'general' | 'announcement' | 'rules' | 'news' | 'loan-rules'
  | 'loan-request' | 'loan-offer' | 'support'
  | 'complaints-member' | 'complaints-admin';

export type ThreadStatus = 'open' | 'under_review' | 'reviewed' | 'denied';
export type ThreadPrefix = '' | 'important' | 'information' | 'rules';

export interface FormField {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'number';
  required: boolean;
  options?: string[];
}

export interface ForumSubmission {
  id: string;
  thread_id: string;
  submitter_id: string;
  answers: Record<string, string>;
  status: 'under_review' | 'reviewed' | 'denied';
  staff_response: string;
  reference: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ForumThread {
  id: string;
  section_id: string;
  title: string;
  body: string;
  author_id: string;
  views: number;
  is_locked: boolean;
  lock_reason: string;
  category: ThreadCategory;
  status: ThreadStatus;
  prefix: string;
  pinned: boolean;
  form_schema: FormField[] | null;
  is_form_template: boolean;
  created_at: string;
  updated_at: string;
  last_post_at: string;
}

export interface ForumPost {
  id: string;
  thread_id: string;
  body: string;
  author_id: string;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
}

export interface ForumThreadListItem extends ForumThread {
  reply_count: number;
}

/** Exact badge set required by the Community Platform spec. */
export const THREAD_STATUS_META: Record<ThreadStatus, { label: string; className: string }> = {
  open: { label: '🔒 Open', className: 'bg-sky-400/15 text-sky-300 border-sky-400/30' },
  under_review: { label: '🔍 Under Review', className: 'bg-yellow-400/15 text-yellow-300 border-yellow-400/30' },
  reviewed: { label: '✅ Reviewed', className: 'bg-green-900/60 text-green-300 border-green-500/40' },
  denied: { label: '❌ Denied', className: 'bg-red-900/60 text-red-300 border-red-500/40' },
};

export const THREAD_PREFIX_META: Record<string, { label: string; className: string }> = {
  important: { label: 'Important', className: 'bg-red-900/60 text-red-200 border-red-500/40' },
  information: { label: 'Information', className: 'bg-green-600/20 text-green-200 border-green-500/40' },
  rules: { label: 'Rules', className: 'bg-sky-400/15 text-sky-200 border-sky-400/30' },
};

export const SUBMISSION_STATUS_META: Record<ForumSubmission['status'], { label: string; className: string }> = {
  under_review: { label: '🔍 Under Review', className: 'bg-yellow-400/15 text-yellow-300 border-yellow-400/30' },
  reviewed: { label: '✅ Reviewed', className: 'bg-green-900/60 text-green-300 border-green-500/40' },
  denied: { label: '❌ Denied', className: 'bg-red-900/60 text-red-300 border-red-500/40' },
};

export interface ForumAuthor {
  id: string;
  handle: string;
  display_name: string | null;
  avatar_initials: string;
  accent: string;
  avatar_url: string | null;
}

export type ForumView =
  | { kind: 'home' }
  | { kind: 'section'; section: ForumSection }
  | { kind: 'thread'; section: ForumSection; thread: ForumThread };

function parseHash(): { section: string | null; thread: string | null } {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const params = new URLSearchParams(raw);
  return { section: params.get('section'), thread: params.get('thread') };
}

export function forumLinkFor(sectionSlug: string, threadId?: string | null): string {
  const url = new URL(window.location.href);
  url.hash = threadId
    ? `#/forum?section=${encodeURIComponent(sectionSlug)}&thread=${encodeURIComponent(threadId)}`
    : `#/forum?section=${encodeURIComponent(sectionSlug)}`;
  return url.toString();
}

export function setForumHash(sectionSlug: string | null, threadId?: string | null) {
  const url = new URL(window.location.href);
  if (!sectionSlug) {
    url.hash = '#/forum';
  } else if (threadId) {
    url.hash = `#/forum?section=${encodeURIComponent(sectionSlug)}&thread=${encodeURIComponent(threadId)}`;
  } else {
    url.hash = `#/forum?section=${encodeURIComponent(sectionSlug)}`;
  }
  window.history.replaceState(null, '', url.toString());
}

export function clearForumHash() {
  const url = new URL(window.location.href);
  if (url.hash.startsWith('#/forum')) {
    url.hash = '';
    window.history.replaceState(null, '', url.toString());
  }
}

/** Remember the current forum deep link so the login redirect can return to it. */
export function stashForumDestination() {
  const { section, thread } = parseHash();
  if (section) sessionStorage.setItem('lrg_forum_dest', JSON.stringify({ section, thread }));
}

export function popForumDestination(): { section: string | null; thread: string | null } | null {
  const raw = sessionStorage.getItem('lrg_forum_dest');
  if (!raw) return null;
  sessionStorage.removeItem('lrg_forum_dest');
  try {
    const parsed = JSON.parse(raw) as { section: string | null; thread: string | null };
    if (parsed.section) return parsed;
  } catch {
    /* ignore malformed stash */
  }
  return null;
}

export function canModerateForum(rbacRole: RbacRole): boolean {
  return isAdminLevel(rbacRole) || hasPermission(rbacRole, 'reports.view');
}

export function isStaffReviewer(rbacRole: RbacRole): boolean {
  return canModerateForum(rbacRole) || hasPermission(rbacRole, 'loans.manage') || hasPermission(rbacRole, 'support.tickets');
}

export async function fetchForumAuthors(ids: string[]): Promise<Record<string, ForumAuthor>> {
  const unique = Array.from(new Set(ids)).filter(Boolean);
  const map: Record<string, ForumAuthor> = {};
  if (unique.length === 0) return map;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, handle, display_name, avatar_initials, accent, avatar_url')
    .in('id', unique);
  if (error || !data) return map;
  for (const row of data) map[row.id] = row as ForumAuthor;
  return map;
}

/** Loads forum state from the current URL hash and subscribes to hash changes. */
export function useForumLocation(): { section: string | null; thread: string | null; version: number } {
  const [loc, setLoc] = useState(() => parseHash());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const onHash = () => {
      setLoc(parseHash());
      setVersion((v) => v + 1);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return { ...loc, version };
}

export function useIsForumAdmin(): boolean {
  const { rbacRole } = useApp();
  return isAdminLevel(rbacRole);
}

export function useCanModerateForum(): boolean {
  const { rbacRole } = useApp();
  return canModerateForum(rbacRole);
}

export function useIsStaffReviewer(): boolean {
  const { rbacRole } = useApp();
  return isStaffReviewer(rbacRole);
}

export function formatTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}
