import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  MessageSquare, Lock, LockOpen, ChevronRight, ChevronDown, ChevronUp, Search, Copy, Check,
  Eye, MessageCircle, Plus, ArrowUp, ArrowDown, Settings, Pencil, Trash2, Loader2,
  ArrowLeft, AlertCircle, ShieldAlert, LayoutGrid, MessagesSquare, Sparkles, FileText,
  ClipboardList, Pin, Send, BadgeCheck, Radio, Mic, Users, ScrollText, HandCoins, LifeBuoy, Gavel,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/store/AppContext';
import { Avatar } from '@/components/Status';
import { PageHeader } from '@/components/AppShell';
import {
  type ForumSection, type ForumThread, type ForumPost, type ForumAuthor,
  type ForumView, type ForumThreadListItem, type ForumSubmission, type FormField,
  type ThreadCategory, type ThreadStatus,
  THREAD_STATUS_META, THREAD_PREFIX_META, SUBMISSION_STATUS_META,
  fetchForumAuthors, forumLinkFor, setForumHash, clearForumHash,
  stashForumDestination, popForumDestination, useForumLocation, useIsForumAdmin,
  useCanModerateForum, useIsStaffReviewer, formatTimeAgo,
} from '@/lib/forum';

const SECTION_ICONS: Record<string, ReactNode> = {
  MessageSquare: <MessageSquare className="h-6 w-6" />,
  MessagesSquare: <MessagesSquare className="h-6 w-6" />,
  LayoutGrid: <LayoutGrid className="h-6 w-6" />,
  Sparkles: <Sparkles className="h-6 w-6" />,
  FileText: <FileText className="h-6 w-6" />,
  ClipboardList: <ClipboardList className="h-6 w-6" />,
  ScrollText: <ScrollText className="h-6 w-6" />,
  HandCoins: <HandCoins className="h-6 w-6" />,
  LifeBuoy: <LifeBuoy className="h-6 w-6" />,
  Gavel: <Gavel className="h-6 w-6" />,
};

function sectionIcon(key: string): ReactNode {
  return SECTION_ICONS[key] ?? <MessageSquare className="h-5 w-5" />;
}

const CATEGORY_OPTIONS: { value: ThreadCategory; label: string }[] = [
  { value: 'general', label: 'General Discussion' },
  { value: 'announcement', label: 'Announcement' },
  { value: 'rules', label: 'Rules' },
  { value: 'news', label: 'News' },
  { value: 'loan-rules', label: 'Loan Center — Management Rules' },
  { value: 'loan-request', label: 'Loan Center — Request' },
  { value: 'loan-offer', label: 'Loan Center — Offer' },
  { value: 'support', label: 'Support Center' },
  { value: 'complaints-member', label: 'Complaints — Member' },
  { value: 'complaints-admin', label: 'Complaints — Administrator' },
];

function CopyLinkButton({ link, label }: { link: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard.writeText(link).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
      title="Copy Link"
      className={copied
        ? 'inline-flex items-center gap-1.5 rounded-lg border border-green-500/40 bg-green-500/10 px-2 py-1.5 text-[11px] font-semibold text-green-300'
        : 'inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-ink-900/60 px-2 py-1.5 text-[11px] font-semibold text-ink-300 transition-all hover:border-gold-500/40 hover:text-gold-300'}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {label ? <span>{copied ? 'Copied' : label}</span> : null}
    </button>
  );
}

function ErrorPanel({ message }: { message: string }) {
  return (
    <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
      <p>{message}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: ThreadStatus }) {
  const meta = THREAD_STATUS_META[status] ?? THREAD_STATUS_META.open;
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta.className}`}>
      {meta.label}
    </span>
  );
}

function PrefixBadge({ prefix }: { prefix: string }) {
  const meta = THREAD_PREFIX_META[prefix];
  if (!meta) return null;
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta.className}`}>
      {meta.label}
    </span>
  );
}

function SubmissionBadge({ status }: { status: ForumSubmission['status'] }) {
  const meta = SUBMISSION_STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta.className}`}>
      {meta.label}
    </span>
  );
}

interface SectionStats {
  [sectionId: string]: { threads: number; messages: number };
}

function Breadcrumbs({ trail }: { trail: { label: string; onClick?: () => void }[] }) {
  return (
    <nav className="mb-4 flex flex-wrap items-center gap-1 text-xs text-ink-400">
      {trail.map((item, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="h-3 w-3 text-ink-500" />}
          {item.onClick ? (
            <button onClick={item.onClick} className="font-semibold uppercase tracking-wider text-gold-400 transition-colors hover:text-gold-300">
              {item.label}
            </button>
          ) : (
            <span className="uppercase tracking-wider text-ink-300">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function LockBadge({ reason }: { reason: string }) {
  return (
    <span
      title={reason ? `Locked: ${reason}` : 'Locked'}
      className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-300"
    >
      <Lock className="h-3 w-3" /> Locked
    </span>
  );
}

function LockDialog({
  title, busy, error, reason, setReason, onSubmit, onClose,
}: {
  title: string;
  busy: boolean;
  error: string | null;
  reason: string;
  setReason: (v: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="panel relative w-full max-w-md p-6 animate-fade-up">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
            <Lock className="h-5 w-5" />
          </div>
          <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">{title}</h3>
        </div>
        <p className="mt-3 text-xs text-ink-300">Locked areas stay visible to everyone, but members can no longer post. You can unlock at any time.</p>
        {error && <div className="mt-3"><ErrorPanel message={error} /></div>}
        <label className="label mt-4" htmlFor="lock-reason">Lock reason (visible to members)</label>
        <textarea
          id="lock-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={300}
          placeholder="e.g. Cleared while moderation reviews the topic"
          className="input-field mt-1"
        />
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost text-xs">Cancel</button>
          <button onClick={onSubmit} disabled={busy} className="btn-gold text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} Lock
          </button>
        </div>
      </div>
    </div>
  );
}

function slugifyKey(label: string, existing: string[]): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';
  let key = base;
  let n = 2;
  while (existing.includes(key)) key = `${base}_${n++}`;
  return key;
}

function FormFieldsEditor({
  fields, setFields,
}: {
  fields: { label: string; type: FormField['type']; required: boolean; options: string }[];
  setFields: (f: { label: string; type: FormField['type']; required: boolean; options: string }[]) => void;
}) {
  const update = (idx: number, patch: Partial<{ label: string; type: FormField['type']; required: boolean; options: string }>) => {
    setFields(fields.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  };
  return (
    <div className="space-y-2">
      {fields.map((f, idx) => (
        <div key={idx} className="rounded-xl border border-white/10 bg-ink-900/60 p-3">
          <div className="flex gap-2">
            <input
              value={f.label}
              onChange={(e) => update(idx, { label: e.target.value })}
              maxLength={120}
              placeholder={`Field ${idx + 1} label (e.g. In-game username)`}
              className="input-field flex-1"
            />
            <button
              onClick={() => setFields(fields.filter((_, i) => i !== idx))}
              title="Remove field"
              className="rounded-lg p-2 text-ink-400 transition-colors hover:bg-red-500/10 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              value={f.type}
              onChange={(e) => update(idx, { type: e.target.value as FormField['type'] })}
              className="input-field w-auto text-xs"
            >
              <option value="text">Short text</option>
              <option value="textarea">Long text</option>
              <option value="number">Number</option>
              <option value="select">Choices</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-300">
              <input
                type="checkbox"
                checked={f.required}
                onChange={(e) => update(idx, { required: e.target.checked })}
                className="h-3.5 w-3.5 accent-gold-500"
              />
              Required
            </label>
          </div>
          {f.type === 'select' && (
            <input
              value={f.options}
              onChange={(e) => update(idx, { options: e.target.value })}
              placeholder="Choices separated by commas (e.g. Yes, No, Maybe)"
              className="input-field mt-2 text-xs"
            />
          )}
        </div>
      ))}
      <button
        onClick={() => setFields([...fields, { label: '', type: 'text', required: false, options: '' }])}
        disabled={fields.length >= 30}
        className="btn-outline w-full text-xs disabled:opacity-50"
      >
        <Plus className="h-3.5 w-3.5" /> Add Field
      </button>
    </div>
  );
}

function buildFormSchema(raw: { label: string; type: FormField['type']; required: boolean; options: string }[]): FormField[] | null {
  const clean = raw.filter((f) => f.label.trim().length > 0);
  if (clean.length === 0) return null;
  const keys: string[] = [];
  return clean.map((f) => {
    const key = slugifyKey(f.label.trim(), keys);
    keys.push(key);
    const field: FormField = { key, label: f.label.trim(), type: f.type, required: f.required };
    if (f.type === 'select') {
      field.options = f.options.split(',').map((o) => o.trim()).filter((o) => o.length > 0);
    }
    return field;
  });
}

function NewThreadDialog({
  busy, error, title, setTitle, body, setBody,
  category, setCategory, useForm, setUseForm, fields, setFields,
  canModerate, prefix, setPrefix,
  onSubmit, onClose,
}: {
  busy: boolean;
  error: string | null;
  title: string;
  setTitle: (v: string) => void;
  body: string;
  setBody: (v: string) => void;
  category: ThreadCategory;
  setCategory: (v: ThreadCategory) => void;
  useForm: boolean;
  setUseForm: (v: boolean) => void;
  fields: { label: string; type: FormField['type']; required: boolean; options: string }[];
  setFields: (f: { label: string; type: FormField['type']; required: boolean; options: string }[]) => void;
  canModerate: boolean;
  prefix: string;
  setPrefix: (v: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const schemaReady = !useForm || fields.some((f) => f.label.trim().length > 0);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="panel relative max-h-[85vh] w-full max-w-lg overflow-y-auto p-6 scrollbar-thin animate-fade-up">
        <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">Start New Thread</h3>
        {error && <div className="mt-3"><ErrorPanel message={error} /></div>}
        <label className="label mt-4" htmlFor="thread-title">Thread title</label>
        <input
          id="thread-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={180}
          placeholder="Give the discussion a clear title"
          className="input-field mt-1"
        />
        <label className="label mt-3" htmlFor="thread-body">First post</label>
        <textarea
          id="thread-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
          maxLength={20000}
          placeholder="Open the discussion…"
          className="input-field mt-1"
        />
        <label className="label mt-3" htmlFor="thread-category">Category</label>
        <select
          id="thread-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as ThreadCategory)}
          className="input-field mt-1"
        >
          {CATEGORY_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        {canModerate && (
          <>
            <label className="label mt-3" htmlFor="thread-prefix">Prefix (staff only)</label>
            <select
              id="thread-prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              className="input-field mt-1"
            >
              <option value="">No prefix</option>
              <option value="important">Important</option>
              <option value="information">Information</option>
              <option value="rules">Rules</option>
            </select>
          </>
        )}
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-gold-500/20 bg-gold-500/5 p-3">
          <input
            type="checkbox"
            checked={useForm}
            onChange={(e) => setUseForm(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-gold-500"
          />
          <span>
            <span className="block text-xs font-bold uppercase tracking-wider text-gold-300">Publish an application format</span>
            <span className="mt-0.5 block text-[11px] text-ink-300">
              Members fill in this form and staff review each submission with a status and reference number (used for loan requests, support and complaints).
            </span>
          </span>
        </label>
        {useForm && (
          <div className="mt-3">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-gold-400">Format Fields</p>
            <FormFieldsEditor fields={fields} setFields={setFields} />
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost text-xs">Cancel</button>
          <button
            onClick={onSubmit}
            disabled={busy || title.trim().length < 3 || body.trim().length < 1 || !schemaReady}
            className="btn-gold text-xs"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Publish Thread
          </button>
        </div>
      </div>
    </div>
  );
}

function FormatEditorDialog({
  busy, error, fields, setFields, onSubmit, onClose,
}: {
  busy: boolean;
  error: string | null;
  fields: { label: string; type: FormField['type']; required: boolean; options: string }[];
  setFields: (f: { label: string; type: FormField['type']; required: boolean; options: string }[]) => void;
  onSubmit: (publish: boolean) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="panel relative max-h-[85vh] w-full max-w-lg overflow-y-auto p-6 scrollbar-thin animate-fade-up">
        <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">Application Format</h3>
        <p className="mt-2 text-xs text-ink-300">Add, remove or adjust the fields members must fill in. Publishing updates the live format immediately.</p>
        {error && <div className="mt-3"><ErrorPanel message={error} /></div>}
        <div className="mt-4">
          <FormFieldsEditor fields={fields} setFields={setFields} />
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost text-xs">Cancel</button>
          <button onClick={() => onSubmit(false)} disabled={busy} className="btn-ghost text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Close Format
          </button>
          <button
            onClick={() => onSubmit(true)}
            disabled={busy || !fields.some((f) => f.label.trim().length > 0)}
            className="btn-gold text-xs"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} Publish Format
          </button>
        </div>
      </div>
    </div>
  );
}

function SectionAdminPanel({
  sections, onClose,
}: {
  sections: ForumSection[];
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('MessageSquare');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editIcon, setEditIcon] = useState('MessageSquare');

  const reload = () => window.dispatchEvent(new CustomEvent('lrg-forum-reload'));

  const create = async () => {
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('forum_create_section', {
      p_name: name.trim(),
      p_description: description.trim(),
      p_icon: icon,
      p_display_order: sections.length + 1,
    });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setName('');
    setDescription('');
    setIcon('MessageSquare');
    void data;
    reload();
  };

  const saveEdit = async (id: string, order: number) => {
    setBusy(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc('forum_update_section', {
      p_section_id: id,
      p_name: editName.trim(),
      p_description: editDescription.trim(),
      p_icon: editIcon,
      p_display_order: order,
    });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setEditing(null);
    reload();
  };

  const move = async (section: ForumSection, dir: -1 | 1) => {
    const ordered = [...sections].sort((a, b) => a.display_order - b.display_order || a.created_at.localeCompare(b.created_at));
    const idx = ordered.findIndex((s) => s.id === section.id);
    const swapWith = ordered[idx + dir];
    if (!swapWith) return;
    setBusy(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc('forum_update_section', {
      p_section_id: swapWith.id,
      p_name: swapWith.name,
      p_description: swapWith.description,
      p_icon: swapWith.icon,
      p_display_order: section.display_order,
    });
    if (!rpcError) {
      await supabase.rpc('forum_update_section', {
        p_section_id: section.id,
        p_name: section.name,
        p_description: section.description,
        p_icon: section.icon,
        p_display_order: swapWith.display_order,
      });
    }
    setBusy(false);
    if (rpcError) setError(rpcError.message);
    reload();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="panel relative max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6 scrollbar-thin animate-fade-up">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold-500/25 bg-gold-500/10 text-gold-400">
              <Settings className="h-5 w-5" />
            </div>
            <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">Community Section Manager</h3>
          </div>
          <button onClick={onClose} className="text-ink-300 hover:text-white">✕</button>
        </div>
        {error && <div className="mt-4"><ErrorPanel message={error} /></div>}

        <div className="mt-5 space-y-2">
          {sections.map((s, idx) => (
            <div key={s.id} className="rounded-xl border border-white/5 bg-ink-900/60 p-3">
              {editing === s.id ? (
                <div className="space-y-2">
                  <input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={120} className="input-field" placeholder="Section name" />
                  <textarea value={editDescription} onChange={(e) => setEditDescription(e.target.value)} maxLength={500} rows={2} className="input-field" placeholder="Section description" />
                  <div className="flex flex-wrap gap-1.5">
                    {Object.keys(SECTION_ICONS).map((k) => (
                      <button
                        key={k}
                        onClick={() => setEditIcon(k)}
                        className={'rounded-lg border p-1.5 text-gold-300 ' + (editIcon === k ? 'border-gold-500/60 bg-gold-500/10' : 'border-white/10 bg-ink-900/60 opacity-70 hover:opacity-100')}
                      >
                        {sectionIcon(k)}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button onClick={() => setEditing(null)} className="btn-ghost text-xs">Cancel</button>
                    <button onClick={() => void saveEdit(s.id, s.display_order)} disabled={busy} className="btn-gold text-xs">
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gold-500/20 bg-gold-500/10 text-gold-400">
                    {sectionIcon(s.icon)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{s.name}</p>
                    <p className="truncate text-xs text-ink-400">{s.description || 'No description'}</p>
                  </div>
                  <button onClick={() => move(s, -1)} disabled={idx === 0 || busy} title="Move up" className="rounded-lg p-1.5 text-ink-300 hover:bg-white/5 hover:text-white disabled:opacity-30">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button onClick={() => move(s, 1)} disabled={idx === sections.length - 1 || busy} title="Move down" className="rounded-lg p-1.5 text-ink-300 hover:bg-white/5 hover:text-white disabled:opacity-30">
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => { setEditing(s.id); setEditName(s.name); setEditDescription(s.description); setEditIcon(s.icon); }}
                    title="Edit section"
                    className="rounded-lg p-1.5 text-ink-300 hover:bg-gold-500/10 hover:text-gold-300"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
          {sections.length === 0 && (
            <p className="rounded-xl border border-white/5 bg-ink-900/60 p-4 text-xs text-ink-300">
              No sections exist yet. Create the first real section below — nothing is added automatically.
            </p>
          )}
        </div>

        <div className="mt-6 rounded-xl border border-gold-500/15 bg-ink-900/60 p-4">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-gold-400">Create Section</p>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Section name" className="input-field mt-3" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} placeholder="Description shown on the community homepage" className="input-field mt-2" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {Object.keys(SECTION_ICONS).map((k) => (
              <button
                key={k}
                onClick={() => setIcon(k)}
                className={'rounded-lg border p-1.5 text-gold-300 ' + (icon === k ? 'border-gold-500/60 bg-gold-500/10' : 'border-white/10 bg-ink-900/60 opacity-70 hover:opacity-100')}
              >
                {sectionIcon(k)}
              </button>
            ))}
          </div>
          <button onClick={() => void create()} disabled={busy || name.trim().length < 2} className="btn-gold mt-3 w-full text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create Section
          </button>
        </div>
      </div>
    </div>
  );
}

function toEditorFields(schema: FormField[] | null): { label: string; type: FormField['type']; required: boolean; options: string }[] {
  if (!schema || schema.length === 0) return [];
  return schema.map((f) => ({
    label: f.label,
    type: f.type,
    required: f.required,
    options: (f.options ?? []).join(', '),
  }));
}

/** Application form + submission history for a format thread. */
function SubmissionsPanel({
  thread, isReviewer, onError,
}: {
  thread: ForumThread;
  isReviewer: boolean;
  onError: (msg: string) => void;
}) {
  const { profile } = useApp();
  const schema = thread.form_schema ?? [];
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [mine, setMine] = useState<ForumSubmission[]>([]);
  const [all, setAll] = useState<ForumSubmission[]>([]);
  const [authors, setAuthors] = useState<Record<string, ForumAuthor>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error: fetchError } = await supabase
      .from('forum_form_submissions')
      .select('*')
      .eq('thread_id', thread.id)
      .order('created_at', { ascending: false });
    if (fetchError) {
      setLocalError('Could not load submissions. Please refresh.');
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as ForumSubmission[];
    setAll(rows);
    setMine(rows.filter((r) => r.submitter_id === profile?.id));
    const reviewerIds = rows.map((r) => r.reviewed_by).filter((v): v is string => Boolean(v));
    if (reviewerIds.length > 0) {
      const { data: authorRows } = await supabase
        .from('profiles')
        .select('id, handle, display_name, avatar_initials, accent, avatar_url')
        .in('id', Array.from(new Set(reviewerIds)));
      const map: Record<string, ForumAuthor> = {};
      for (const row of authorRows ?? []) map[row.id] = row as ForumAuthor;
      setAuthors(map);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.id]);

  const missingRequired = schema.filter((f) => f.required && (answers[f.key] ?? '').trim() === '');

  const submit = async () => {
    if (missingRequired.length > 0 || busy) return;
    setBusy(true);
    setLocalError(null);
    const { error: rpcError } = await supabase.rpc('forum_submit_form', {
      p_thread_id: thread.id,
      p_answers: answers,
    });
    setBusy(false);
    if (rpcError) {
      setLocalError(rpcError.message);
      return;
    }
    setAnswers({});
    void load();
  };

  const setSubmissionStatus = async (id: string, status: ForumSubmission['status']) => {
    const current = all.find((r) => r.id === id);
    const { error: rpcError } = await supabase.rpc('forum_set_submission_status', {
      p_submission_id: id,
      p_status: status,
      p_response: current?.staff_response ?? '',
    });
    if (rpcError) {
      onError(rpcError.message);
      return;
    }
    void load();
  };

  const saveResponse = async (id: string, response: string) => {
    const current = all.find((r) => r.id === id);
    if (!current) return;
    const { error: rpcError } = await supabase.rpc('forum_set_submission_status', {
      p_submission_id: id,
      p_status: current.status,
      p_response: response,
    });
    if (rpcError) {
      onError(rpcError.message);
      return;
    }
    void load();
  };

  const visible = isReviewer ? all : mine;

  return (
    <div className="panel mt-5 overflow-hidden rounded-2xl border border-gold-500/20 bg-ink-850/80">
      <div className="flex items-center gap-3 border-b border-white/5 p-4 sm:p-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold-500/25 bg-gold-500/10 text-gold-400">
          <ClipboardList className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <h3 className="font-display text-base font-bold uppercase tracking-wide text-white">Application</h3>
          <p className="text-[11px] text-ink-400">
            {isReviewer ? 'All member submissions with review controls.' : 'Fill in the published format. Staff review every submission — nothing is approved automatically.'}
          </p>
        </div>
      </div>

      {localError && <div className="px-4 pt-3 sm:px-5"><ErrorPanel message={localError} /></div>}

      {!isReviewer && (
        <div className="p-4 sm:p-5">
          <div className="space-y-3">
            {schema.map((f) => (
              <div key={f.key}>
                <label className="label" htmlFor={`f-${f.key}`}>
                  {f.label}{f.required && <span className="text-red-400"> *</span>}
                </label>
                {f.type === 'textarea' ? (
                  <textarea
                    id={`f-${f.key}`}
                    value={answers[f.key] ?? ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    rows={3}
                    maxLength={5000}
                    className="input-field mt-1"
                  />
                ) : f.type === 'select' ? (
                  <select
                    id={`f-${f.key}`}
                    value={answers[f.key] ?? ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="input-field mt-1"
                  >
                    <option value="">Choose…</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`f-${f.key}`}
                    type={f.type === 'number' ? 'text' : 'text'}
                    inputMode={f.type === 'number' ? 'decimal' : undefined}
                    value={answers[f.key] ?? ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    maxLength={f.type === 'text' ? 200 : 5000}
                    className="input-field mt-1"
                  />
                )}
              </div>
            ))}
            {missingRequired.length > 0 && (
              <p className="text-[11px] text-ink-400">{missingRequired.length} required field{missingRequired.length > 1 ? 's' : ''} left to fill.</p>
            )}
            <button
              onClick={() => void submit()}
              disabled={busy || missingRequired.length > 0 || schema.length === 0}
              className="btn-gold w-full text-xs disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Submit Application
            </button>
          </div>

          {loading ? (
            <p className="mt-4 text-xs text-ink-400">Loading your submissions…</p>
          ) : mine.length > 0 && (
            <div className="mt-5 border-t border-white/5 pt-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-gold-400">My Submissions</p>
              <div className="space-y-2">
                {mine.map((s) => (
                  <div key={s.id} className="rounded-xl border border-white/5 bg-ink-900/60 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-gold-300">{s.reference}</span>
                      <SubmissionBadge status={s.status} />
                      <span className="text-[10px] text-ink-500">{formatTimeAgo(s.created_at)}</span>
                    </div>
                    {s.staff_response && (
                      <p className="mt-2 rounded-lg border border-gold-500/15 bg-gold-500/5 p-2 text-xs text-ink-200">
                        <span className="font-bold text-gold-300">Staff response:</span> {s.staff_response}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {isReviewer && (
        <div className="p-4 sm:p-5">
          {loading ? (
            <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-gold-500" /></div>
          ) : visible.length === 0 ? (
            <p className="text-xs text-ink-400">No submissions yet.</p>
          ) : (
            <div className="space-y-2">
              {visible.map((s) => (
                <SubmissionReviewCard
                  key={s.id}
                  submission={s}
                  reviewerName={authors[s.reviewed_by ?? '']?.handle ?? ''}
                  onStatus={(status) => void setSubmissionStatus(s.id, status)}
                  onResponse={(response) => void saveResponse(s.id, response)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SubmissionReviewCard({
  submission, reviewerName, onStatus, onResponse,
}: {
  submission: ForumSubmission;
  reviewerName: string;
  onStatus: (status: ForumSubmission['status']) => void;
  onResponse: (response: string) => void;
}) {
  const [editingResponse, setEditingResponse] = useState(false);
  const [response, setResponse] = useState(submission.staff_response);
  return (
    <div className="rounded-xl border border-white/5 bg-ink-900/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold text-gold-300">{submission.reference}</span>
        <SubmissionBadge status={submission.status} />
        <span className="text-[10px] text-ink-500">{formatTimeAgo(submission.created_at)}</span>
        {submission.reviewed_at && <span className="text-[10px] text-ink-500">· reviewed by {reviewerName || 'staff'}</span>}
      </div>
      <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
        {Object.entries(submission.answers).map(([k, v]) => (
          <div key={k} className="rounded-lg bg-ink-850/70 px-2 py-1.5">
            <dt className="text-[10px] uppercase tracking-wider text-ink-500">{k.replace(/_/g, ' ')}</dt>
            <dd className="break-words text-ink-100">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {(['under_review', 'reviewed', 'denied'] as const).map((st) => (
          <button
            key={st}
            onClick={() => onStatus(st)}
            disabled={submission.status === st}
            className={'rounded-lg border px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-all disabled:opacity-100 ' +
              (submission.status === st ? SUBMISSION_STATUS_META[st].className : 'border-white/10 bg-ink-900/60 text-ink-300 hover:border-gold-500/40 hover:text-gold-300')}
          >
            {SUBMISSION_STATUS_META[st].label}
          </button>
        ))}
        {!editingResponse ? (
          <button onClick={() => { setEditingResponse(true); setResponse(submission.staff_response); }} className="rounded-lg border border-white/10 bg-ink-900/60 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-300 transition-all hover:border-gold-500/40 hover:text-gold-300">
            <Pencil className="mr-1 inline h-3 w-3" /> Response
          </button>
        ) : (
          <span className="flex flex-1 items-center gap-1.5">
            <input
              value={response}
              onChange={(e) => setResponse(e.target.value)}
              maxLength={4000}
              placeholder="Visible to the member…"
              className="input-field flex-1 text-xs"
            />
            <button onClick={() => { setEditingResponse(false); onResponse(response.trim()); }} className="btn-gold px-2 py-1 text-[10px]">
              <Check className="h-3 w-3" />
            </button>
          </span>
        )}
      </div>
      {submission.staff_response && !editingResponse && (
        <p className="mt-2 rounded-lg border border-gold-500/15 bg-gold-500/5 p-2 text-xs text-ink-200">
          <span className="font-bold text-gold-300">Staff response:</span> {submission.staff_response}
        </p>
      )}
    </div>
  );
}

export function ForumPage() {
  const { navigate, profile } = useApp();
  const loc = useForumLocation();
  const isForumAdmin = useIsForumAdmin();
  const canModerate = useCanModerateForum();
  const isReviewer = useIsStaffReviewer();

  const [view, setView] = useState<ForumView>({ kind: 'home' });
  const [sections, setSections] = useState<ForumSection[]>([]);
  const [sectionStats, setSectionStats] = useState<SectionStats>({});
  const [threads, setThreads] = useState<ForumThreadListItem[]>([]);
  const [threadAuthors, setThreadAuthors] = useState<Record<string, ForumAuthor>>({});
  const [posts, setPosts] = useState<ForumPost[]>([]);
  const [postAuthors, setPostAuthors] = useState<Record<string, ForumAuthor>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  const [showNewThread, setShowNewThread] = useState(false);
  const [ntTitle, setNtTitle] = useState('');
  const [ntBody, setNtBody] = useState('');
  const [ntCategory, setNtCategory] = useState<ThreadCategory>('general');
  const [ntPrefix, setNtPrefix] = useState('');
  const [ntUseForm, setNtUseForm] = useState(false);
  const [ntFields, setNtFields] = useState<{ label: string; type: FormField['type']; required: boolean; options: string }[]>([{ label: '', type: 'text', required: false, options: '' }]);
  const [ntBusy, setNtBusy] = useState(false);
  const [ntError, setNtError] = useState<string | null>(null);

  const [reply, setReply] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');

  const [lockTarget, setLockTarget] = useState<{ kind: 'section' | 'thread'; id: string; name: string } | null>(null);
  const [lockReason, setLockReason] = useState('');
  const [lockBusy, setLockBusy] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);

  const [showSectionAdmin, setShowSectionAdmin] = useState(false);
  const [showUnlockConfirm, setShowUnlockConfirm] = useState<{ kind: 'section' | 'thread'; id: string; name: string } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<ForumThread | null>(null);
  const [showFormatEditor, setShowFormatEditor] = useState<ForumThread | null>(null);
  const [formatBusy, setFormatBusy] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [formatFields, setFormatFields] = useState<{ label: string; type: FormField['type']; required: boolean; options: string }[]>([]);

  // Load sections and compute live per-section stats from real records.
  const loadSections = async () => {
    const { data: sectionsData, error: sectionsError } = await supabase
      .from('forum_sections')
      .select('*')
      .order('display_order', { ascending: true });
    if (sectionsError) {
      setError('Could not load community sections. Please refresh.');
      setLoading(false);
      return [] as ForumSection[];
    }
    const list = (sectionsData ?? []) as ForumSection[];
    setSections(list);
    if (list.length > 0) {
      const { data: countsData } = await supabase
        .from('forum_threads')
        .select('id, section_id')
        .in('section_id', list.map((s) => s.id));
      const counts: SectionStats = {};
      for (const s of list) counts[s.id] = { threads: 0, messages: 0 };
      const threadIds: string[] = [];
      for (const t of countsData ?? []) {
        if (counts[t.section_id]) counts[t.section_id].threads += 1;
        threadIds.push(t.id);
      }
      if (threadIds.length > 0) {
        const { data: postsRows } = await supabase
          .from('forum_posts')
          .select('thread_id')
          .in('thread_id', threadIds);
        const perThread: Record<string, number> = {};
        for (const p of postsRows ?? []) perThread[p.thread_id] = (perThread[p.thread_id] ?? 0) + 1;
        for (const t of countsData ?? []) {
          if (counts[t.section_id]) counts[t.section_id].messages += perThread[t.id] ?? 0;
        }
      }
      setSectionStats(counts);
    } else {
      setSectionStats({});
    }
    setLoading(false);
    return list;
  };

  const loadThreads = async (sectionId: string) => {
    const { data, error: listError } = await supabase
      .from('forum_threads')
      .select('*')
      .eq('section_id', sectionId)
      .order('pinned', { ascending: false })
      .order('last_post_at', { ascending: false });
    if (listError) {
      setError('Could not load threads. Please refresh.');
      return;
    }
    const list = (data ?? []) as ForumThread[];
    const replyCounts: Record<string, number> = {};
    if (list.length > 0) {
      const { data: postRows } = await supabase
        .from('forum_posts')
        .select('thread_id')
        .in('thread_id', list.map((t) => t.id));
      for (const p of postRows ?? []) replyCounts[p.thread_id] = (replyCounts[p.thread_id] ?? 0) + 1;
    }
    setThreads(list.map((t) => ({ ...t, reply_count: replyCounts[t.id] ?? 0 })));
    const authors = await fetchForumAuthors(list.map((t) => t.author_id));
    setThreadAuthors(authors);
  };

  // Initial load + live updates for section-level stats and lock state.
  useEffect(() => {
    void loadSections();
    const channel = supabase
      .channel('forum-sections-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'forum_sections' }, () => { void loadSections(); })
      .subscribe();
    const onReload = () => { void loadSections(); };
    window.addEventListener('lrg-forum-reload', onReload);
    return () => {
      void supabase.removeChannel(channel);
      window.removeEventListener('lrg-forum-reload', onReload);
    };
  }, []);

  // Deep-link navigation from the URL hash (survives refresh, arrives via login redirect).
  useEffect(() => {
    let cancelled = false;
    const apply = async () => {
      setError(null);
      const stash = popForumDestination();
      let sectionSlug = loc.section;
      let threadId = loc.thread;
      if (stash && !sectionSlug) {
        sectionSlug = stash.section;
        threadId = stash.thread;
      }
      if (!sectionSlug) {
        setView({ kind: 'home' });
        setForumHash(null);
        clearForumHash();
        return;
      }
      const list = sections.length > 0 ? sections : await loadSections();
      if (cancelled) return;
      const section = list.find((s) => s.slug === sectionSlug);
      if (!section) {
        setView({ kind: 'home' });
        setForumHash(null);
        return;
      }
      if (!threadId) {
        setView({ kind: 'section', section });
        setForumHash(section.slug, null);
        await loadThreads(section.id);
        return;
      }
      const { data: threadData, error: threadError } = await supabase
        .from('forum_threads')
        .select('*')
        .eq('id', threadId)
        .maybeSingle();
      if (cancelled) return;
      if (threadError || !threadData) {
        setView({ kind: 'section', section });
        setForumHash(section.slug, null);
        await loadThreads(section.id);
        return;
      }
      setView({ kind: 'section', section });
      await loadThreads(section.id);
      const thread = threadData as ForumThread;
      setView({ kind: 'thread', section, thread });
      setForumHash(section.slug, thread.id);
      void supabase.rpc('forum_increment_views', { p_thread_id: thread.id });
      const { data: postsData, error: postsError } = await supabase
        .from('forum_posts')
        .select('*')
        .eq('thread_id', thread.id)
        .order('created_at', { ascending: true });
      if (cancelled) return;
      if (postsError) {
        setError('Could not load the discussion. Please refresh.');
        return;
      }
      setPosts((postsData ?? []) as ForumPost[]);
      setPostAuthors(await fetchForumAuthors(((postsData ?? []) as ForumPost[]).map((p) => p.author_id)));
    };
    void apply();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.section, loc.thread, loc.version]);

  const goHome = () => {
    setForumHash(null);
    clearForumHash();
    setView({ kind: 'home' });
    setThreads([]);
    setPosts([]);
  };

  const goSection = (section: ForumSection) => {
    setForumHash(section.slug, null);
    setView({ kind: 'section', section });
    setPosts([]);
    void loadThreads(section.id);
  };

  const openThread = async (thread: ForumThreadListItem | ForumThread) => {
    const section = view.kind === 'home' ? sections.find((s) => s.id === (thread as ForumThread).section_id) : view.section;
    if (!section) return;
    setForumHash(section.slug, thread.id);
    setView({ kind: 'thread', section, thread });
    void supabase.rpc('forum_increment_views', { p_thread_id: thread.id });
    const { data: postsData, error: postsError } = await supabase
      .from('forum_posts')
      .select('*')
      .eq('thread_id', thread.id)
      .order('created_at', { ascending: true });
    if (postsError) {
      setError('Could not load the discussion. Please refresh.');
      return;
    }
    setPosts((postsData ?? []) as ForumPost[]);
    setPostAuthors(await fetchForumAuthors(((postsData ?? []) as ForumPost[]).map((p) => p.author_id)));
  };

  const createThread = async () => {
    if (view.kind !== 'section') return;
    setNtBusy(true);
    setNtError(null);
    const schema = ntUseForm ? buildFormSchema(ntFields) : null;
    if (ntUseForm && (!schema || schema.length === 0)) {
      setNtBusy(false);
      setNtError('Add at least one field to the application format.');
      return;
    }
    const { data, error: rpcError } = await supabase.rpc('forum_publish_thread', {
      p_section_id: view.section.id,
      p_title: ntTitle.trim(),
      p_body: ntBody.trim(),
      p_category: ntCategory,
      p_prefix: canModerate ? ntPrefix : '',
      p_is_form_template: Boolean(ntUseForm && schema),
      p_form_schema: ntUseForm && schema ? JSON.parse(JSON.stringify(schema)) : null,
    });
    setNtBusy(false);
    if (rpcError || !data) {
      setNtError(rpcError?.message ?? 'Could not publish the thread. Please try again.');
      return;
    }
    setShowNewThread(false);
    setNtTitle('');
    setNtBody('');
    setNtCategory('general');
    setNtPrefix('');
    setNtUseForm(false);
    setNtFields([{ label: '', type: 'text', required: false, options: '' }]);
    await loadThreads(view.section.id);
    void loadSections();
    const created = await supabase.from('forum_threads').select('*').eq('id', data).maybeSingle();
    if (created.data) {
      const t = created.data as ForumThread;
      setThreads((prev) => [{ ...t, reply_count: 0 }, ...prev]);
      void openThread(t);
    }
  };

  const addReply = async () => {
    if (view.kind !== 'thread' || reply.trim().length === 0) return;
    setReplyBusy(true);
    const { error: rpcError } = await supabase.rpc('forum_add_post', {
      p_thread_id: view.thread.id,
      p_body: reply.trim(),
    });
    setReplyBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setReply('');
    const { data: postsData } = await supabase
      .from('forum_posts')
      .select('*')
      .eq('thread_id', view.thread.id)
      .order('created_at', { ascending: true });
    setPosts((postsData ?? []) as ForumPost[]);
    setPostAuthors(await fetchForumAuthors(((postsData ?? []) as ForumPost[]).map((p) => p.author_id)));
    if (view.kind === 'thread') loadThreads(view.section.id);
    void loadSections();
  };

  const saveEdit = async () => {
    if (!editingPostId) return;
    const { error: rpcError } = await supabase.rpc('forum_edit_post', {
      p_post_id: editingPostId,
      p_body: editBody.trim(),
    });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setEditingPostId(null);
    setEditBody('');
    setPosts((prev) => prev.map((p) => (p.id === editingPostId ? { ...p, body: editBody.trim(), edited_at: new Date().toISOString() } : p)));
  };

  const deletePost = async (postId: string) => {
    const { error: rpcError } = await supabase.rpc('forum_delete_post', { p_post_id: postId });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    void loadSections();
  };

  const setThreadStatus = async (thread: ForumThread, status: ThreadStatus) => {
    const { error: rpcError } = await supabase.rpc('forum_set_thread_status', {
      p_thread_id: thread.id,
      p_status: status,
    });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setView((v) => (v.kind === 'thread' && v.thread.id === thread.id ? { ...v, thread: { ...v.thread, status } } : v));
    void loadThreads(thread.section_id);
  };

  const setThreadPrefix = async (thread: ForumThread, prefix: string) => {
    const { error: rpcError } = await supabase.rpc('forum_set_thread_prefix', {
      p_thread_id: thread.id,
      p_prefix: prefix,
    });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setView((v) => (v.kind === 'thread' && v.thread.id === thread.id ? { ...v, thread: { ...v.thread, prefix } } : v));
    void loadThreads(thread.section_id);
  };

  const toggleThreadPin = async (thread: ForumThread) => {
    const { error: rpcError } = await supabase.rpc('forum_set_thread_pinned', {
      p_thread_id: thread.id,
      p_pinned: !thread.pinned,
    });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setView((v) => (v.kind === 'thread' && v.thread.id === thread.id ? { ...v, thread: { ...v.thread, pinned: !thread.pinned } } : v));
    void loadThreads(thread.section_id);
  };

  const deleteThread = async (thread: ForumThread) => {
    const { error: rpcError } = await supabase.rpc('forum_delete_thread', { p_thread_id: thread.id });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setShowDeleteConfirm(null);
    goSection(view.kind === 'thread' ? view.section : sections[0]);
  };

  const openFormatEditor = (thread: ForumThread) => {
    setFormatFields(toEditorFields(thread.form_schema));
    setFormatError(null);
    setShowFormatEditor(thread);
  };

  const saveFormat = async (thread: ForumThread, publish: boolean) => {
    setFormatBusy(true);
    setFormatError(null);
    const schema = publish ? buildFormSchema(formatFields) : null;
    if (publish && (!schema || schema.length === 0)) {
      setFormatBusy(false);
      setFormatError('Add at least one field with a label before publishing.');
      return;
    }
    const { error: rpcError } = await supabase.rpc('forum_update_form_schema', {
      p_thread_id: thread.id,
      p_form_schema: schema ? JSON.parse(JSON.stringify(schema)) : null,
    });
    setFormatBusy(false);
    if (rpcError) {
      setFormatError(rpcError.message);
      return;
    }
    setShowFormatEditor(null);
    setView((v) => (v.kind === 'thread' && v.thread.id === thread.id
      ? { ...v, thread: { ...v.thread, form_schema: schema, is_form_template: Boolean(schema) } }
      : v));
    void loadThreads(thread.section_id);
  };

  const submitLock = async () => {
    if (!lockTarget) return;
    setLockBusy(true);
    setLockError(null);
    const { error: rpcError } = lockTarget.kind === 'section'
      ? await supabase.rpc('forum_set_section_lock', { p_section_id: lockTarget.id, p_locked: true, p_reason: lockReason.trim() })
      : await supabase.rpc('forum_set_thread_lock', { p_thread_id: lockTarget.id, p_locked: true, p_reason: lockReason.trim() });
    setLockBusy(false);
    if (rpcError) {
      setLockError(rpcError.message);
      return;
    }
    const target = lockTarget;
    setLockTarget(null);
    setLockReason('');
    void loadSections();
    if (target.kind === 'thread') {
      setView((v) => (v.kind === 'thread' && v.thread.id === target.id ? { ...v, thread: { ...v.thread, is_locked: true, lock_reason: lockReason.trim() } } : v));
    } else {
      setSections((prev) => prev.map((s) => (s.id === target.id ? { ...s, is_locked: true, lock_reason: lockReason.trim() } : s)));
      setView((v) => (v.kind === 'section' && v.section.id === target.id ? { ...v, section: { ...v.section, is_locked: true, lock_reason: lockReason.trim() } } : v));
    }
  };

  const unlock = async (target: { kind: 'section' | 'thread'; id: string }) => {
    const { error: rpcError } = target.kind === 'section'
      ? await supabase.rpc('forum_set_section_lock', { p_section_id: target.id, p_locked: false, p_reason: '' })
      : await supabase.rpc('forum_set_thread_lock', { p_thread_id: target.id, p_locked: false, p_reason: '' });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setShowUnlockConfirm(null);
    void loadSections();
    if (target.kind === 'thread') {
      setView((v) => (v.kind === 'thread' && v.thread.id === target.id ? { ...v, thread: { ...v.thread, is_locked: false, lock_reason: '' } } : v));
    } else {
      setSections((prev) => prev.map((s) => (s.id === target.id ? { ...s, is_locked: false, lock_reason: '' } : s)));
      setView((v) => (v.kind === 'section' && v.section.id === target.id ? { ...v, section: { ...v.section, is_locked: false, lock_reason: '' } } : v));
    }
  };

  const orderedSections = useMemo(
    () => [...sections].sort((a, b) => a.display_order - b.display_order || a.created_at.localeCompare(b.created_at)),
    [sections],
  );

  const filteredSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orderedSections;
    return orderedSections.filter((s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q));
  }, [orderedSections, search]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.title.toLowerCase().includes(q));
  }, [threads, search]);

  const canPostInSection = (section: ForumSection) => !section.is_locked;
  const totalThreads = Object.values(sectionStats).reduce((sum, s) => sum + s.threads, 0);
  const totalMessages = Object.values(sectionStats).reduce((sum, s) => sum + s.messages, 0);
  const currentSection = view.kind === 'home' ? null : view.section;
  const currentThread = view.kind === 'thread' ? view.thread : null;
  const threadLocked = currentThread?.is_locked || currentSection?.is_locked;

  const renderHome = () => (
    <>
      <section className="relative mb-6 overflow-hidden rounded-3xl border border-gold-500/20 bg-ink-900/70 shadow-panel">
        <div className="pointer-events-none absolute inset-0 hero-grid opacity-[0.35]" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gold-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4 sm:gap-5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-gold-500/30 bg-ink-950/80 p-2 shadow-[0_0_28px_rgba(212,160,23,0.25)] sm:h-20 sm:w-20">
              <img src="/assets/live-russia-logo.png" alt="LIVE RUSSIA GAMING" className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-gold-400">LIVE RUSSIA GAMING</p>
              <h1 className="mt-1 font-display text-2xl font-black uppercase leading-tight tracking-wide text-white sm:text-3xl lg:text-4xl">
                Community <span className="text-gold-400">Platform</span>
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-300">
                Announcements, rules, news, the Loan Center, Support Center, Complaints and more — every section holds its own discussions and applications.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:flex-row sm:items-center">
            {isForumAdmin && (
              <button onClick={() => setShowSectionAdmin(true)} className="btn-outline text-xs">
                <Settings className="h-4 w-4" /> Manage Sections
              </button>
            )}
            <button onClick={() => navigate('staff')} className="btn-gold text-xs">
              <Users className="h-4 w-4" /> Staff Directory
            </button>
          </div>
        </div>
        <div className="relative grid grid-cols-3 divide-x divide-white/5 border-t border-white/5 bg-ink-950/50">
          <div className="px-4 py-3 text-center">
            <p className="font-display text-lg font-bold text-gold-400 sm:text-xl">{totalThreads.toLocaleString()}</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-400">Threads</p>
          </div>
          <div className="px-4 py-3 text-center">
            <p className="font-display text-lg font-bold text-gold-400 sm:text-xl">{totalMessages.toLocaleString()}</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-400">Messages</p>
          </div>
          <div className="px-4 py-3 text-center">
            <p className="font-display text-lg font-bold text-gold-400 sm:text-xl">{orderedSections.length}</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-400">Sections</p>
          </div>
        </div>
      </section>

      <div className="relative mb-5">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search community sections…"
          className="input-field pl-9"
        />
      </div>

      <div className="mb-2 flex items-center gap-2">
        <Sparkles className="h-3.5 w-3.5 text-gold-500" />
        <h2 className="text-[11px] font-bold uppercase tracking-[0.25em] text-gold-400">Community Sections</h2>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-gold-500" />
        </div>
      ) : filteredSections.length === 0 ? (
        <div className="panel p-10 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-500/25 bg-gold-500/10 text-gold-400">
            <LayoutGrid className="h-7 w-7" />
          </div>
          <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">
            {search ? 'No sections match your search' : 'The community platform is ready for its first section'}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-300">
            {search
              ? 'Try a different search term.'
              : 'No community sections have been created yet. Administrators can use Manage Sections to publish the real community sections — nothing is added automatically.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredSections.map((s, idx) => {
            const stats = sectionStats[s.id] ?? { threads: 0, messages: 0 };
            const isOpen = expanded.has(s.id);
            return (
              <div
                key={s.id}
                className="group panel-hover overflow-hidden rounded-2xl border border-gold-500/15 bg-ink-850/80 shadow-panel transition-all animate-fade-up hover:border-gold-500/35 hover:shadow-[0_0_24px_rgba(212,160,23,0.12)]"
                style={{ animationDelay: `${idx * 60}ms` }}
              >
                <div className="flex flex-col p-4 sm:p-5">
                  <div className="flex items-start gap-4">
                    <button
                      onClick={() => goSection(s)}
                      aria-label={`Open ${s.name}`}
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-gold-500/25 bg-gradient-to-br from-gold-500/15 to-ink-950 text-gold-400 transition-all hover:border-gold-500/50 hover:shadow-[0_0_22px_rgba(212,160,23,0.3)]"
                    >
                      {s.is_locked ? <Lock className="h-6 w-6 text-red-400" /> : sectionIcon(s.icon)}
                    </button>
                    <button onClick={() => goSection(s)} className="min-w-0 flex-1 text-left">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold uppercase tracking-wide text-white transition-colors group-hover:text-gold-300">{s.name}</h3>
                        {s.is_locked && <LockBadge reason={s.lock_reason} />}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-300 sm:text-sm">{s.description || 'No description yet.'}</p>
                    </button>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/5 pt-3">
                    <div className="flex items-center gap-3 text-[11px] text-ink-400">
                      <span className="inline-flex items-center gap-1" title="Threads"><MessageSquare className="h-3 w-3 text-gold-500/70" /> <span className="font-semibold text-ink-200">{stats.threads}</span> threads</span>
                      <span className="inline-flex items-center gap-1" title="Messages"><MessageCircle className="h-3 w-3 text-gold-500/70" /> <span className="font-semibold text-ink-200">{stats.messages}</span> messages</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <CopyLinkButton link={forumLinkFor(s.slug)} />
                      <button
                        onClick={() => setExpanded((prev) => { const next = new Set(prev); if (next.has(s.id)) next.delete(s.id); else next.add(s.id); return next; })}
                        title={isOpen ? 'Collapse' : 'Expand'}
                        aria-expanded={isOpen}
                        className="rounded-lg border border-white/10 bg-ink-900/60 p-1.5 text-ink-300 transition-all hover:border-gold-500/40 hover:text-gold-300"
                      >
                        {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
                {isOpen && (
                  <div className="border-t border-white/5 bg-ink-900/40 px-4 py-3 sm:px-5">
                    <SectionPreview section={s} onOpenThread={openThread} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-8 mb-2 flex items-center gap-2">
        <Radio className="h-3.5 w-3.5 text-gold-500" />
        <h2 className="text-[11px] font-bold uppercase tracking-[0.25em] text-gold-400">Live Entertainment</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <button
          onClick={() => navigate('radio')}
          className="group panel-hover relative overflow-hidden rounded-2xl border border-gold-500/15 bg-ink-850/80 p-5 text-left shadow-panel transition-all animate-fade-up hover:border-gold-500/35 hover:shadow-[0_0_24px_rgba(212,160,23,0.12)]"
          style={{ animationDelay: '60ms' }}
        >
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gold-500/10 blur-2xl transition-opacity group-hover:opacity-150" />
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-gold-500/25 bg-gradient-to-br from-gold-500/15 to-ink-950 text-gold-400 transition-all group-hover:shadow-[0_0_22px_rgba(212,160,23,0.3)]">
              <Radio className="h-6 w-6" />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-base font-bold uppercase tracking-wide text-white transition-colors group-hover:text-gold-300">Community Radio</span>
              <span className="mt-1 block text-xs leading-relaxed text-ink-300 sm:text-sm">The station of LIVE RUSSIA GAMING — live shows, requests and a premium player, all inside the community.</span>
              <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gold-400">Open Radio <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" /></span>
            </span>
          </div>
        </button>
        <button
          onClick={() => navigate('calls')}
          className="group panel-hover relative overflow-hidden rounded-2xl border border-gold-500/15 bg-ink-850/80 p-5 text-left shadow-panel transition-all animate-fade-up hover:border-gold-500/35 hover:shadow-[0_0_24px_rgba(212,160,23,0.12)]"
          style={{ animationDelay: '120ms' }}
        >
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-cyan-500/10 blur-2xl" />
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-cyan-400/15 to-ink-950 text-cyan-300 transition-all group-hover:shadow-[0_0_22px_rgba(34,211,238,0.25)]">
              <Mic className="h-6 w-6" />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-base font-bold uppercase tracking-wide text-white transition-colors group-hover:text-gold-300">Voice Rooms</span>
              <span className="mt-1 block text-xs leading-relaxed text-ink-300 sm:text-sm">Real voice rooms with live microphones — join a room, talk with members and host your own sessions.</span>
              <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gold-400">Open Voice Rooms <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" /></span>
            </span>
          </div>
        </button>
      </div>

      <div className="mt-8 mb-2 flex items-center gap-2">
        <Users className="h-3.5 w-3.5 text-gold-500" />
        <h2 className="text-[11px] font-bold uppercase tracking-[0.25em] text-gold-400">The Team</h2>
      </div>
      <button
        onClick={() => navigate('staff')}
        className="group panel-hover relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border border-gold-500/15 bg-ink-850/80 p-5 text-left shadow-panel transition-all animate-fade-up hover:border-gold-500/35 hover:shadow-[0_0_24px_rgba(212,160,23,0.12)]"
      >
        <div className="pointer-events-none absolute -left-10 -top-10 h-32 w-32 rounded-full bg-gold-500/10 blur-2xl" />
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-gold-500/25 bg-gradient-to-br from-gold-500/15 to-ink-950 text-gold-400 transition-all group-hover:shadow-[0_0_22px_rgba(212,160,23,0.3)]">
          <Users className="h-6 w-6" />
        </span>
        <span className="min-w-0">
          <span className="block font-display text-base font-bold uppercase tracking-wide text-white transition-colors group-hover:text-gold-300">Staff Directory</span>
          <span className="mt-1 block text-xs leading-relaxed text-ink-300 sm:text-sm">The official departments and team members who keep LIVE RUSSIA GAMING running — loan management, events, moderation, administration and support.</span>
          <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gold-400">View The Team <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" /></span>
        </span>
      </button>
    </>
  );

  function SectionPreview({ section, onOpenThread }: { section: ForumSection; onOpenThread: (t: ForumThreadListItem) => void }) {
    const [preview, setPreview] = useState<ForumThreadListItem[] | null>(null);
    useEffect(() => {
      let cancelled = false;
      void (async () => {
        const { data } = await supabase
          .from('forum_threads')
          .select('*')
          .eq('section_id', section.id)
          .order('pinned', { ascending: false })
          .order('last_post_at', { ascending: false })
          .limit(3);
        if (cancelled) return;
        const list = (data ?? []) as ForumThread[];
        setPreview(list.map((t) => ({ ...t, reply_count: 0 })));
      })();
      return () => { cancelled = true; };
    }, [section.id]);
    if (!preview) return <p className="text-xs text-ink-400">Loading latest threads…</p>;
    if (preview.length === 0) return <p className="text-xs text-ink-400">No threads in this section yet.</p>;
    return (
      <div className="space-y-1.5">
        {preview.map((t) => (
          <button key={t.id} onClick={() => onOpenThread(t)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/5">
            {t.is_locked ? <Lock className="h-3.5 w-3.5 shrink-0 text-red-400" /> : <MessageCircle className="h-3.5 w-3.5 shrink-0 text-gold-500/70" />}
            {t.prefix ? <PrefixBadge prefix={t.prefix} /> : null}
            <span className="min-w-0 flex-1 truncate text-xs text-ink-200">{t.title}</span>
            <Eye className="h-3 w-3 shrink-0 text-ink-500" />
            <span className="text-[10px] text-ink-400">{t.views}</span>
          </button>
        ))}
      </div>
    );
  }

  const renderSection = () => {
    if (view.kind !== 'section') return null;
    const s = view.section;
    return (
      <>
        <Breadcrumbs trail={[{ label: 'Community', onClick: goHome }, { label: s.name }]} />
        <PageHeader
          icon={s.is_locked ? <Lock className="h-6 w-6 text-red-400" /> : sectionIcon(s.icon)}
          title={s.name}
          subtitle={s.description || undefined}
          actions={
            <>
              <CopyLinkButton link={forumLinkFor(s.slug)} label="Copy Link" />
              {canModerate && (s.is_locked ? (
                <button onClick={() => setShowUnlockConfirm({ kind: 'section', id: s.id, name: s.name })} className="btn-outline text-xs">
                  <LockOpen className="h-4 w-4" /> Unlock
                </button>
              ) : (
                <button onClick={() => { setLockTarget({ kind: 'section', id: s.id, name: s.name }); setLockReason(''); setLockError(null); }} className="btn-outline text-xs">
                  <Lock className="h-4 w-4" /> Lock
                </button>
              ))}
              {isForumAdmin && (
                <button onClick={() => setShowSectionAdmin(true)} className="btn-outline text-xs">
                  <Settings className="h-4 w-4" /> Manage
                </button>
              )}
              <button
                onClick={() => { setShowNewThread(true); setNtError(null); }}
                disabled={!canPostInSection(s)}
                className="btn-gold text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> New Thread
              </button>
            </>
          }
        />
        {s.is_locked && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p>This section is locked{s.lock_reason ? ` — ${s.lock_reason}` : ''}. Existing discussions remain visible, but new threads cannot be created.</p>
          </div>
        )}
        {error && <ErrorPanel message={error} />}
        <div className="relative mb-5">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search threads in this section…" className="input-field pl-9" />
        </div>
        {filteredThreads.length === 0 ? (
          <div className="panel p-10 text-center">
            <MessageSquare className="mx-auto mb-3 h-10 w-10 text-ink-500" />
            <h3 className="font-display text-base font-bold uppercase tracking-wide text-white">
              {search ? 'No threads match your search' : 'No threads yet'}
            </h3>
            <p className="mt-2 text-sm text-ink-300">
              {search ? 'Try a different search term.' : s.is_locked ? 'New threads are disabled while this section is locked.' : 'Be the first to start a discussion here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredThreads.map((t, idx) => {
              const author = threadAuthors[t.author_id];
              return (
                <button
                  key={t.id}
                  onClick={() => void openThread(t)}
                  className="panel-hover flex w-full items-center gap-4 rounded-xl border border-white/5 bg-ink-850/70 p-4 text-left animate-fade-up"
                  style={{ animationDelay: `${idx * 40}ms` }}
                >
                  <Avatar
                    initials={author?.avatar_initials ?? '??'}
                    accent={author?.accent ?? '#d4a017'}
                    imageUrl={author?.avatar_url ?? undefined}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {t.pinned && <Pin className="h-3.5 w-3.5 shrink-0 text-gold-400" />}
                      <h3 className="truncate text-sm font-semibold text-white transition-colors group-hover:text-gold-300">{t.title}</h3>
                      {t.prefix && <PrefixBadge prefix={t.prefix} />}
                      <StatusBadge status={t.status} />
                      {t.is_form_template && (
                        <span className="inline-flex items-center gap-1 rounded border border-gold-500/30 bg-gold-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold-300">
                          <ClipboardList className="h-3 w-3" /> Application
                        </span>
                      )}
                      {t.is_locked && <LockBadge reason={t.lock_reason} />}
                    </div>
                    <p className="mt-0.5 text-[11px] text-ink-400">
                      by <span className="font-semibold text-gold-400">{author?.handle ?? 'member'}</span>
                      {' · '}{formatTimeAgo(t.created_at)}
                    </p>
                  </div>
                  <div className="hidden shrink-0 items-center gap-4 text-[11px] text-ink-400 sm:flex">
                    <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" /> {t.reply_count} replies</span>
                    <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> {t.views} views</span>
                    <ChevronRight className="h-4 w-4 text-gold-500/60" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </>
    );
  };

  const renderThread = () => {
    if (view.kind !== 'thread') return null;
    const { section: s, thread: t } = view;
    const author = threadAuthors[t.author_id] ?? postAuthors[t.author_id];
    const mine = t.author_id === profile?.id;
    const allMessages = [{ id: `first-${t.id}`, thread_id: t.id, body: t.body, author_id: t.author_id, edited_at: null, deleted_at: null, created_at: t.created_at } as ForumPost, ...posts];
    return (
      <>
        <Breadcrumbs trail={[
          { label: 'Community', onClick: goHome },
          { label: s.name, onClick: () => goSection(s) },
          { label: t.title },
        ]} />
        <PageHeader
          icon={t.is_locked ? <Lock className="h-6 w-6 text-red-400" /> : <MessageSquare className="h-6 w-6" />}
          title={t.title}
          subtitle={`Started by ${author?.handle ?? 'member'} · ${new Date(t.created_at).toLocaleString()}`}
          actions={
            <>
              <CopyLinkButton link={forumLinkFor(s.slug, t.id)} label="Copy Link" />
              {canModerate && (t.is_locked ? (
                <button onClick={() => setShowUnlockConfirm({ kind: 'thread', id: t.id, name: t.title })} className="btn-outline text-xs">
                  <LockOpen className="h-4 w-4" /> Unlock
                </button>
              ) : (
                <button onClick={() => { setLockTarget({ kind: 'thread', id: t.id, name: t.title }); setLockReason(''); setLockError(null); }} className="btn-outline text-xs">
                  <Lock className="h-4 w-4" /> Lock
                </button>
              ))}
              {(mine || canModerate) && (
                <button onClick={() => setShowDeleteConfirm(t)} className="btn-outline text-xs hover:!border-red-500/40 hover:!text-red-300">
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              )}
            </>
          }
        />
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[11px] text-ink-400">
          <StatusBadge status={t.status} />
          {t.prefix && <PrefixBadge prefix={t.prefix} />}
          {t.pinned && (
            <span className="inline-flex items-center gap-1 rounded border border-gold-500/30 bg-gold-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold-300">
              <Pin className="h-3 w-3" /> Pinned
            </span>
          )}
          {t.is_locked && <LockBadge reason={t.lock_reason} />}
          <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> {t.views} views</span>
          <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" /> {posts.length} replies</span>
        </div>

        {canModerate && (
          <div className="panel mb-4 flex flex-wrap items-center gap-2 rounded-xl p-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold-400">Staff Review</span>
            {(['open', 'under_review', 'reviewed', 'denied'] as const).map((st) => (
              <button
                key={st}
                onClick={() => void setThreadStatus(t, st)}
                disabled={t.status === st}
                className={'rounded-lg border px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-all ' +
                  (t.status === st ? THREAD_STATUS_META[st].className : 'border-white/10 bg-ink-900/60 text-ink-300 hover:border-gold-500/40 hover:text-gold-300')}
              >
                {THREAD_STATUS_META[st].label}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-white/10" />
            {(['', 'important', 'information', 'rules'] as const).map((pf) => (
              <button
                key={pf || 'none'}
                onClick={() => void setThreadPrefix(t, pf)}
                disabled={t.prefix === pf}
                className={'rounded-lg border px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-all ' +
                  (t.prefix === pf ? 'border-gold-500/50 bg-gold-500/10 text-gold-300' : 'border-white/10 bg-ink-900/60 text-ink-300 hover:border-gold-500/40 hover:text-gold-300')}
              >
                {pf ? THREAD_PREFIX_META[pf].label : 'No Prefix'}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-white/10" />
            <button
              onClick={() => void toggleThreadPin(t)}
              className={'rounded-lg border px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-all ' +
                (t.pinned ? 'border-gold-500/50 bg-gold-500/10 text-gold-300' : 'border-white/10 bg-ink-900/60 text-ink-300 hover:border-gold-500/40 hover:text-gold-300')}
            >
              <Pin className="mr-1 inline h-3 w-3" /> {t.pinned ? 'Unpin' : 'Pin'}
            </button>
          </div>
        )}

        {(mine || canModerate) && (
          <div className="mb-4 flex justify-end">
            <button onClick={() => openFormatEditor(t)} className="btn-outline text-xs">
              <ClipboardList className="h-4 w-4" /> {t.is_form_template ? 'Edit Application Format' : 'Publish Application Format'}
            </button>
          </div>
        )}

        {error && <ErrorPanel message={error} />}
        {t.is_locked && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p>This discussion is locked{t.lock_reason ? ` — ${t.lock_reason}` : ''}. Existing replies stay visible, but no new replies can be added.</p>
          </div>
        )}

        {t.is_form_template && <SubmissionsPanel thread={t} isReviewer={isReviewer} onError={setError} />}

        <div className="mt-5 space-y-3">
          {allMessages.map((p, idx) => {
            const pa = p.author_id === t.author_id ? (author ?? postAuthors[p.author_id]) : postAuthors[p.author_id];
            const isMine = p.author_id === profile?.id;
            const canEdit = isMine && !p.deleted_at;
            const canDelete = (isMine || canModerate) && !p.deleted_at;
            return (
              <div key={p.id} className="panel overflow-hidden rounded-2xl border border-white/5 bg-ink-850/80 animate-fade-up" style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}>
                <div className="flex items-start gap-3 p-4 sm:gap-4 sm:p-5">
                  <Avatar
                    initials={pa?.avatar_initials ?? '??'}
                    accent={pa?.accent ?? '#d4a017'}
                    imageUrl={pa?.avatar_url ?? undefined}
                    size="md"
                    onClick={() => { navigate('profile'); }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-gold-300">{pa?.handle ?? 'member'}</span>
                      {idx === 0 && <span className="rounded border border-gold-500/30 bg-gold-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-gold-300">First Post</span>}
                      <span className="text-[10px] text-ink-500">
                        {new Date(p.created_at).toLocaleString()}
                        {p.edited_at ? ' · edited' : ''}
                      </span>
                    </div>
                    {editingPostId === p.id ? (
                      <div className="mt-2">
                        <textarea value={editBody} onChange={(e) => setEditBody(e.target.value)} rows={4} maxLength={20000} className="input-field" />
                        <div className="mt-2 flex gap-2">
                          <button onClick={() => void saveEdit()} className="btn-gold text-xs"><Check className="h-3.5 w-3.5" /> Save</button>
                          <button onClick={() => { setEditingPostId(null); setEditBody(''); }} className="btn-ghost text-xs">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-100">{p.body}</p>
                    )}
                  </div>
                  {(canEdit || canDelete) && editingPostId !== p.id && (
                    <div className="flex shrink-0 gap-1">
                      {canEdit && (
                        <button onClick={() => { setEditingPostId(p.id); setEditBody(p.body); }} title="Edit reply" className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-gold-500/10 hover:text-gold-300">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button onClick={() => void deletePost(p.id)} title="Remove reply" className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-red-500/10 hover:text-red-400">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {threadLocked ? (
          <div className="panel mt-5 flex items-center justify-center gap-2 p-5 text-sm text-ink-300">
            <Lock className="h-4 w-4 text-red-400" /> Replies are closed for this discussion.
          </div>
        ) : (
          <div className="panel mt-5 p-4 sm:p-5">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-gold-400">Add Your Reply</p>
            <textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              rows={3}
              maxLength={20000}
              placeholder="Write a reply…"
              className="input-field"
            />
            <div className="mt-3 flex justify-end">
              <button onClick={() => void addReply()} disabled={replyBusy || reply.trim().length === 0} className="btn-gold text-xs">
                {replyBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} Post Reply
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 flex justify-start">
          <button onClick={() => goSection(s)} className="btn-ghost text-xs">
            <ArrowLeft className="h-4 w-4" /> Back to {s.name}
          </button>
        </div>
      </>
    );
  };

  return (
    <>
      {view.kind === 'home' && renderHome()}
      {view.kind === 'section' && renderSection()}
      {view.kind === 'thread' && renderThread()}

      {showNewThread && view.kind === 'section' && (
        <NewThreadDialog
          busy={ntBusy}
          error={ntError}
          title={ntTitle}
          setTitle={setNtTitle}
          body={ntBody}
          setBody={setNtBody}
          category={ntCategory}
          setCategory={setNtCategory}
          useForm={ntUseForm}
          setUseForm={setNtUseForm}
          fields={ntFields}
          setFields={setNtFields}
          canModerate={canModerate}
          prefix={ntPrefix}
          setPrefix={setNtPrefix}
          onSubmit={() => void createThread()}
          onClose={() => setShowNewThread(false)}
        />
      )}

      {showFormatEditor && (
        <FormatEditorDialog
          busy={formatBusy}
          error={formatError}
          fields={formatFields}
          setFields={setFormatFields}
          onSubmit={(publish) => void saveFormat(showFormatEditor, publish)}
          onClose={() => setShowFormatEditor(null)}
        />
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShowDeleteConfirm(null)} />
          <div className="panel relative w-full max-w-sm p-6 animate-fade-up">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">Delete Thread?</h3>
            <p className="mt-2 text-xs text-ink-300">“{showDeleteConfirm.title}” will be removed from view. Its record is kept for staff history.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setShowDeleteConfirm(null)} className="btn-ghost text-xs">Cancel</button>
              <button onClick={() => void deleteThread(showDeleteConfirm)} className="btn-gold text-xs">
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {lockTarget && (
        <LockDialog
          title={`Lock ${lockTarget.kind === 'section' ? 'Section' : 'Thread'}: ${lockTarget.name}`}
          busy={lockBusy}
          error={lockError}
          reason={lockReason}
          setReason={setLockReason}
          onSubmit={() => void submitLock()}
          onClose={() => { setLockTarget(null); setLockError(null); }}
        />
      )}

      {showUnlockConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShowUnlockConfirm(null)} />
          <div className="panel relative w-full max-w-sm p-6 animate-fade-up">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">Unlock {showUnlockConfirm.kind === 'section' ? 'Section' : 'Thread'}?</h3>
            <p className="mt-2 text-xs text-ink-300">Members will be able to post in “{showUnlockConfirm.name}” again.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setShowUnlockConfirm(null)} className="btn-ghost text-xs">Cancel</button>
              <button onClick={() => void unlock(showUnlockConfirm)} className="btn-gold text-xs">
                <LockOpen className="h-4 w-4" /> Unlock
              </button>
            </div>
          </div>
        </div>
      )}

      {showSectionAdmin && <SectionAdminPanel sections={orderedSections} onClose={() => setShowSectionAdmin(false)} />}
    </>
  );
}
