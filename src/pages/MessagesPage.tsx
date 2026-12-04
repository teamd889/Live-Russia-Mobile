import { useEffect, useState, useRef, useCallback } from 'react';
import { MessagesSquare, Send, ArrowLeft, Loader2, UserPlus, X } from 'lucide-react';
import { PageHeader } from '@/components/AppShell';
import { Panel, EmptyState } from '@/components/ui';
import { Avatar } from '@/components/Status';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/store/AppContext';
import { cn } from '@/lib/utils';

interface ConversationRow {
  id: string;
  initiator_id: string;
  recipient_id: string;
  topic: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

interface ReceiptRow {
  conversation_id: string;
  last_read_at: string;
}

interface Counterpart {
  id: string;
  handle: string;
  display_name: string;
  avatar_initials: string;
  accent: string;
  avatar_url: string | null;
}

export function MessagesPage() {
  const { user } = useApp();
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [counterparts, setCounterparts] = useState<Record<string, Counterpart>>({});
  const [receipts, setReceipts] = useState<Record<string, string>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [newTopic, setNewTopic] = useState('');
  const [newBody, setNewBody] = useState('');
  const [members, setMembers] = useState<Counterpart[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    const { data, error: err } = await supabase
      .from('conversations')
      .select('*')
      .or(`initiator_id.eq.${user.id},recipient_id.eq.${user.id}`)
      .order('updated_at', { ascending: false });
    if (err) {
      setError(err.message);
      setLoading(false);
      return;
    }
    const rows = (data as ConversationRow[]) || [];
    setConversations(rows);

    const otherIds = rows.map((c) => (c.initiator_id === user.id ? c.recipient_id : c.initiator_id));
    if (otherIds.length > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, handle, display_name, avatar_initials, accent, avatar_url')
        .in('id', otherIds);
      const map: Record<string, Counterpart> = {};
      for (const p of (profs as Counterpart[]) || []) map[p.id] = p;
      setCounterparts(map);
    }

    const { data: rcpts } = await supabase
      .from('conversation_receipts')
      .select('conversation_id, last_read_at')
      .eq('user_id', user.id);
    const rmap: Record<string, string> = {};
    for (const r of (rcpts as ReceiptRow[]) || []) rmap[r.conversation_id] = r.last_read_at;
    setReceipts(rmap);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  // Realtime: refresh list + thread on new messages
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('messages-page')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversation_messages' }, () => {
        void loadConversations();
        void loadMessages(activeIdRef.current);
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user, loadConversations]);

  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  const loadMessages = useCallback(async (convId: string | null) => {
    if (!convId) {
      setMessages([]);
      return;
    }
    const { data } = await supabase
      .from('conversation_messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true });
    setMessages((data as MessageRow[]) || []);
  }, []);

  useEffect(() => {
    void loadMessages(activeId);
    if (activeId && user) {
      void supabase
        .from('conversation_receipts')
        .update({ last_read_at: new Date().toISOString() })
        .eq('conversation_id', activeId)
        .eq('user_id', user.id);
    }
  }, [activeId, loadMessages, user]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async () => {
    if (!user || !activeId || !input.trim()) return;
    setSending(true);
    setError(null);
    const { error: err } = await supabase.from('conversation_messages').insert({
      conversation_id: activeId,
      sender_id: user.id,
      body: input.trim(),
    });
    if (err) setError(err.message);
    else setInput('');
    await loadMessages(activeId);
    await supabase
      .from('conversation_receipts')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', activeId)
      .eq('user_id', user.id);
    setSending(false);
  };

  const openNewConversation = async () => {
    setShowNew(true);
    const { data } = await supabase
      .from('profiles')
      .select('id, handle, display_name, avatar_initials, accent, avatar_url')
      .order('handle', { ascending: true })
      .limit(200);
    setMembers((data as Counterpart[]) || []);
  };

  const startConversation = async (recipientId: string) => {
    if (!user || recipientId === user.id) return;
    setError(null);
    const { data, error: err } = await supabase.rpc('start_conversation', {
      p_recipient: recipientId,
      p_topic: newTopic.trim() || 'Conversation',
      p_body: newBody.trim(),
    });
    if (err) {
      setError(err.message);
      return;
    }
    setShowNew(false);
    setNewTopic('');
    setNewBody('');
    await loadConversations();
    if (data) setActiveId(data as string);
  };

  const isUnread = (c: ConversationRow) => {
    const lastRead = receipts[c.id];
    if (!lastRead) return true;
    // a conversation is unread if the latest message from the other person is newer than last read
    return false;
  };

  const filteredMembers = members.filter(
    (m) => m.id !== user?.id && `${m.handle} ${m.display_name}`.toLowerCase().includes(memberQuery.toLowerCase()),
  );

  const activeConv = conversations.find((c) => c.id === activeId);
  const counterpartFor = (c: ConversationRow): Counterpart | undefined =>
    counterparts[c.initiator_id === user?.id ? c.recipient_id : c.initiator_id];

  if (!activeId) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Messages"
          subtitle="Private conversations between members"
          icon={<MessagesSquare className="h-5 w-5" />}
          actions={
            <button onClick={openNewConversation} className="btn-gold text-xs">
              <UserPlus className="h-3.5 w-3.5" /> New Conversation
            </button>
          }
        />
        {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">{error}</p>}
        {showNew && (
          <Panel className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-white">Start a conversation</h3>
              <button onClick={() => setShowNew(false)} className="text-ink-400 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3">
              <input
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                placeholder="Topic (optional)"
                className="input-field"
              />
              <textarea
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                placeholder="Your first message…"
                rows={3}
                className="input-field resize-none"
              />
            </div>
            <div className="mt-4">
              <input
                value={memberQuery}
                onChange={(e) => setMemberQuery(e.target.value)}
                placeholder="Find a member…"
                className="input-field mb-2"
              />
              <div className="max-h-60 space-y-1 overflow-y-auto">
                {filteredMembers.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => startConversation(m.id)}
                    disabled={!newBody.trim()}
                    className="flex w-full items-center gap-3 rounded-xl border border-white/5 bg-ink-900/40 p-3 text-left transition-colors hover:border-gold-500/30 disabled:opacity-40"
                  >
                    <Avatar initials={m.avatar_initials || '??'} accent={m.accent || '#d4a017'} size="sm" imageUrl={m.avatar_url} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{m.handle}</p>
                      <p className="truncate text-xs text-ink-300">{m.display_name}</p>
                    </div>
                  </button>
                ))}
              </div>
              {!newBody.trim() && <p className="mt-2 text-xs text-ink-400">Write your first message above to pick a member.</p>}
            </div>
          </Panel>
        )}
        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-gold-500" /></div>
        ) : conversations.length === 0 ? (
          <Panel>
            <EmptyState icon={<MessagesSquare className="h-6 w-6" />} title="No conversations yet" subtitle="Start one from a member's profile or with the button above." />
          </Panel>
        ) : (
          <div className="space-y-2">
            {conversations.map((c) => {
              const other = counterpartFor(c);
              const unread = isUnread(c);
              return (
                <button
                  key={c.id}
                  onClick={() => setActiveId(c.id)}
                  className="flex w-full items-center gap-4 rounded-2xl border border-white/5 bg-ink-900/40 p-4 text-left transition-colors hover:border-gold-500/30"
                >
                  <Avatar initials={other?.avatar_initials || '??'} accent={other?.accent || '#d4a017'} size="md" imageUrl={other?.avatar_url} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-display text-sm font-semibold text-white">{other?.handle || 'Member'}</p>
                      {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" />}
                    </div>
                    <p className="truncate text-xs text-ink-300">{c.topic || 'Conversation'}</p>
                  </div>
                  <p className="shrink-0 text-xs text-ink-400">{new Date(c.updated_at).toLocaleDateString()}</p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Thread view
  return (
    <div className="space-y-6">
      <PageHeader
        title={counterpartFor(activeConv!)?.handle || 'Conversation'}
        subtitle={activeConv?.topic || ''}
        icon={<MessagesSquare className="h-5 w-5" />}
        actions={
          <button onClick={() => setActiveId(null)} className="btn-outline text-xs">
            <ArrowLeft className="h-3.5 w-3.5" /> All conversations
          </button>
        }
      />
      {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">{error}</p>}
      <Panel className="flex flex-col">
        <div className="max-h-[55vh] min-h-[300px] space-y-3 overflow-y-auto p-5">
          {messages.map((m) => {
            const mine = m.sender_id === user?.id;
            const other = counterpartFor(activeConv!);
            return (
              <div key={m.id} className={cn('flex items-end gap-2', mine && 'flex-row-reverse')}>
                {!mine && <Avatar initials={other?.avatar_initials || '??'} accent={other?.accent || '#d4a017'} size="xs" imageUrl={other?.avatar_url} />}
                <div className={cn('max-w-[75%] rounded-2xl px-4 py-2.5', mine ? 'bg-gold-500/15 text-gold-50' : 'bg-ink-800/80 text-white')}>
                  <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                  <p className="mt-1 text-[10px] text-ink-400">{new Date(m.created_at).toLocaleString()}</p>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
        <div className="flex items-center gap-2 border-t border-white/5 p-4">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Type a message…"
            className="input-field flex-1"
          />
          <button onClick={handleSend} disabled={sending || !input.trim()} className="btn-gold px-4 disabled:opacity-50">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
      </Panel>
    </div>
  );
}
