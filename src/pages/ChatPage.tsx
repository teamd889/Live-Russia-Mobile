import { useState, useEffect, useCallback, useRef } from 'react';
import { Send, Reply, Trash2, ArrowLeft, AtSign, Circle, Paperclip, Mic, Square, X, Play, Loader2, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/store/AppContext';
import { PageHeader } from '@/components/AppShell';
import { hasPermission } from '@/lib/rbac';
import { notifyMention, notifyReply } from '@/lib/notifications';
import { recordEngagement } from '@/lib/streaks';
import { cn } from '@/lib/utils';

interface MessageAttachment {
  id: string;
  record_id: string | null;
  filename: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
}

interface ChatMessage {
  id: string;
  user_id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  avatar_initials: string;
  accent: string;
  role: string;
  secondary_role: string | null;
  body: string;
  reply_to: string | null;
  reply_preview: string | null;
  mentions: string[] | null;
  deleted: boolean;
  deleted_by: string | null;
  created_at: string;
}

interface PresenceEntry {
  user_id: string;
  status: string;
  last_seen: string;
}

const PAGE_SIZE = 50;

export function ChatPage() {
  const { profile, user, rbacRole, secondaryRole, refreshProfile } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [presence, setPresence] = useState<PresenceEntry[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [mentionQuery, setMentionQuery] = useState<{ start: number; query: string } | null>(null);
  const [mentionMembers, setMentionMembers] = useState<{ handle: string; display_name: string }[]>([]);
  const [timeoutActive, setTimeoutActive] = useState(false);
  const [timeoutExpiry, setTimeoutExpiry] = useState<string | null>(null);
  const [banned, setBanned] = useState(false);
  const [memberProfiles, setMemberProfiles] = useState<{ id: string; handle: string; avatar_url: string | null; avatar_initials: string; accent: string }[]>([]);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [pendingVoice, setPendingVoice] = useState<{ blob: Blob; duration: number } | null>(null);
  const [messageMedia, setMessageMedia] = useState<Record<string, MessageAttachment[]>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);
  const allProfilesRef = useRef<{ id: string; handle: string; avatar_url: string | null; avatar_initials: string; accent: string }[]>([]);

  const IMAGE_MAX = 10 * 1024 * 1024;
  const VIDEO_MAX = 50 * 1024 * 1024;

  const publicUrl = (path: string) => supabase.storage.from('attachments').getPublicUrl(path).data.publicUrl;

  const fetchMedia = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const { data } = await supabase
      .from('attachments')
      .select('id,record_id,filename,storage_path,mime_type,size_bytes')
      .eq('table_name', 'chat_messages')
      .in('record_id', ids);
    const rows = (data as MessageAttachment[]) || [];
    setMessageMedia((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = [];
      for (const r of rows) {
        if (r.record_id) {
          if (!next[r.record_id]) next[r.record_id] = [];
          next[r.record_id].push(r);
        }
      }
      return next;
    });
  }, []);

  const uploadToStorage = useCallback(async (file: File | Blob, name: string): Promise<string | null> => {
    if (!user) return null;
    const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() : '';
    const safe = `${user.id}/chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext ? `.${ext}` : ''}`;
    const { error } = await supabase.storage.from('attachments').upload(safe, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    });
    if (error) {
      setError(`Upload failed: ${error.message}`);
      return null;
    }
    return safe;
  }, [user]);

  const canModerate = hasPermission(rbacRole, 'moderation.tools') || hasPermission(rbacRole, 'moderation.ban');
  const canDeleteAny = canModerate || hasPermission(rbacRole, 'admin.access');

  const checkBanAndTimeout = useCallback(async () => {
    if (!user) return;
    const now = new Date().toISOString();
    const [{ data: activeBans }, { data: activeTimeouts }] = await Promise.all([
      supabase.from('bans').select('id,expires_at').eq('user_id', user.id).eq('active', true).or(`expires_at.is.null,expires_at.gt.${now}`),
      supabase.from('chat_timeouts').select('id,expires_at').eq('user_id', user.id).eq('active', true).gt('expires_at', now),
    ]);
    if (activeBans && activeBans.length > 0) {
      setBanned(true);
      return;
    }
    setBanned(false);
    if (activeTimeouts && activeTimeouts.length > 0) {
      setTimeoutActive(true);
      setTimeoutExpiry(activeTimeouts[0].expires_at);
    } else {
      setTimeoutActive(false);
      setTimeoutExpiry(null);
    }
  }, [user]);

  const loadMessages = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('chat_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (err) {
      setError(err.message);
      setLoading(false);
      return;
    }
    setMessages((data || []).reverse());
    setLoading(false);
    fetchMedia(((data || []) as ChatMessage[]).map((m) => m.id));
  }, [fetchMedia]);

  const loadPresence = useCallback(async () => {
    const [presenceRes, profileRes] = await Promise.all([
      supabase.from('member_presence').select('user_id,status,last_seen'),
      supabase.from('profiles').select('id,handle,avatar_url,avatar_initials,accent'),
    ]);
    setPresence(presenceRes.data || []);
    const profiles = (profileRes.data as { id: string; handle: string; avatar_url: string | null; avatar_initials: string; accent: string }[]) || [];
    setMemberProfiles(profiles);
    allProfilesRef.current = profiles;
  }, []);

  const updatePresence = useCallback(async (status: string) => {
    if (!user) return;
    await supabase.from('member_presence').upsert({
      user_id: user.id,
      status,
      last_seen: new Date().toISOString(),
    }, { onConflict: 'user_id' });
  }, [user]);

  useEffect(() => {
    loadMessages();
    loadPresence();
    checkBanAndTimeout();
    updatePresence('online');

    const channel = supabase
      .channel('community-chat')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
        setMessages((prev) => [...prev, payload.new as ChatMessage]);
        fetchMedia([(payload.new as ChatMessage).id]);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, (payload) => {
        const updated = payload.new as ChatMessage;
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, (payload) => {
        setMessages((prev) => prev.filter((m) => m.id !== payload.old.id));
      })
      .subscribe();

    const presenceChannel = supabase
      .channel('chat-presence')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'member_presence' }, () => {
        loadPresence();
      })
      .subscribe();

    const timeoutChannel = supabase
      .channel('chat-timeouts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_timeouts' }, () => {
        checkBanAndTimeout();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bans' }, () => {
        checkBanAndTimeout();
      })
      .subscribe();

    const handleVisibility = () => {
      updatePresence(document.hidden ? 'idle' : 'online');
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const beforeUnload = () => updatePresence('offline');
    window.addEventListener('beforeunload', beforeUnload);

    return () => {
      channel.unsubscribe();
      presenceChannel.unsubscribe();
      timeoutChannel.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', beforeUnload);
      updatePresence('offline');
    };
  }, [loadMessages, loadPresence, checkBanAndTimeout, updatePresence, fetchMedia]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleMentionSearch = useCallback(async (query: string) => {
    if (query.length < 1) {
      setMentionMembers([]);
      return;
    }
    const { data } = await supabase
      .from('profiles')
      .select('handle,display_name')
      .ilike('handle', `${query}%`)
      .limit(5);
    setMentionMembers(data || []);
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInput(val);
    const cursorPos = e.target.selectionStart ?? val.length;
    const beforeCursor = val.substring(0, cursorPos);
    const atMatch = beforeCursor.match(/@(\w*)$/);
    if (atMatch) {
      const start = beforeCursor.lastIndexOf('@');
      setMentionQuery({ start, query: atMatch[1] });
      handleMentionSearch(atMatch[1]);
    } else {
      setMentionQuery(null);
      setMentionMembers([]);
    }
  };

  const insertMention = (handle: string) => {
    if (!mentionQuery) return;
    const before = input.substring(0, mentionQuery.start);
    const after = input.substring(mentionQuery.start + mentionQuery.query.length + 1);
    const newVal = `${before}@${handle} ${after}`;
    setInput(newVal);
    setMentionQuery(null);
    setMentionMembers([]);
    inputRef.current?.focus();
  };

  const parseMentions = (text: string): string[] => {
    const matches = text.match(/@(\w+)/g);
    return matches ? matches.map((m) => m.substring(1)) : [];
  };

  const handlePickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    if (!isImage && !isVideo) {
      setError('Only image and video files can be attached to chat messages.');
      return;
    }
    if (isImage && file.size > IMAGE_MAX) {
      setError('Image is too large. Maximum size is 10 MB.');
      return;
    }
    if (isVideo && file.size > VIDEO_MAX) {
      setError('Video is too large. Maximum size is 50 MB.');
      return;
    }
    setError(null);
    setPendingFile(file);
    setPendingPreview(file.type.startsWith('image/') ? URL.createObjectURL(file) : null);
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Voice recording is not supported on this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recordChunksRef.current = [];
      rec.ondataavailable = (e) => recordChunksRef.current.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const duration = Math.round((Date.now() - recordStartRef.current) / 1000);
        const blob = new Blob(recordChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (blob.size > 0) setPendingVoice({ blob, duration });
      };
      mediaRecorderRef.current = rec;
      recordStartRef.current = Date.now();
      rec.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      setError('Microphone permission was denied. Allow microphone access to record voice messages.');
    }
  };

  const stopRecording = (keep: boolean) => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (!keep) recordChunksRef.current = [];
    rec.stop();
    mediaRecorderRef.current = null;
    setRecording(false);
    if (!keep) setRecordSeconds(0);
  };

  const handleSend = async () => {
    if ((!input.trim() && !pendingFile && !pendingVoice) || !user || !profile) return;
    if (banned) {
      setError('You are banned and cannot send messages.');
      return;
    }
    if (timeoutActive) {
      setError(`You are timed out until ${new Date(timeoutExpiry || '').toLocaleString()}.`);
      return;
    }
    setSending(true);
    setError(null);

    const mentions = parseMentions(input);
    const roleStr = rbacRole as string;
    const secRoleStr = secondaryRole as string | null;

    const { data: inserted, error: insertErr } = await supabase
      .from('chat_messages')
      .insert({
        user_id: user.id,
        handle: profile.handle,
        display_name: profile.display_name,
        avatar_url: profile.avatar_url,
        avatar_initials: profile.avatar_initials,
        accent: profile.accent,
        role: roleStr,
        secondary_role: secRoleStr,
        body: input.trim(),
        reply_to: replyTo?.id || null,
        reply_preview: replyTo ? `${replyTo.display_name}: ${replyTo.body.substring(0, 80)}` : null,
        mentions,
      })
      .select('id')
      .single();

    if (insertErr) {
      setError(insertErr.message);
    } else {
      const msgId = (inserted as { id: string } | null)?.id || null;
      let mediaOk = true;
      if (pendingFile && msgId) {
        const path = await uploadToStorage(pendingFile, pendingFile.name);
        if (path) {
          const { error: attErr } = await supabase.from('attachments').insert({
            user_id: user.id,
            table_name: 'chat_messages',
            record_id: msgId,
            filename: pendingFile.name,
            storage_path: path,
            mime_type: pendingFile.type,
            size_bytes: pendingFile.size,
          });
          if (attErr) {
            mediaOk = false;
            setError(`Message sent but the attachment failed to save: ${attErr.message}`);
          }
        } else {
          mediaOk = false;
        }
      }
      if (pendingVoice && msgId) {
        const ext = pendingVoice.blob.type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([pendingVoice.blob], `voice-${Date.now()}.${ext}`, { type: pendingVoice.blob.type });
        const path = await uploadToStorage(file, file.name);
        if (path) {
          const { error: attErr } = await supabase.from('attachments').insert({
            user_id: user.id,
            table_name: 'chat_messages',
            record_id: msgId,
            filename: 'Voice message',
            storage_path: path,
            mime_type: file.type,
            size_bytes: file.size,
          });
          if (attErr) {
            mediaOk = false;
            setError(`Message sent but the voice recording failed to save: ${attErr.message}`);
          }
        } else {
          mediaOk = false;
        }
      }
      if (mediaOk && msgId) fetchMedia([msgId]);
      if (mentions.length > 0) {
        const { data: mentionedProfiles } = await supabase
          .from('profiles')
          .select('id')
          .in('handle', mentions);
        for (const mp of mentionedProfiles || []) {
          if (mp.id !== user.id) {
            notifyMention(mp.id, profile.handle, 'chat');
          }
        }
      }
      if (replyTo && replyTo.user_id !== user.id) {
        notifyReply(replyTo.user_id, profile.handle, replyTo.body);
      }
      void recordEngagement('message');
      setInput('');
      setReplyTo(null);
      setPendingFile(null);
      setPendingPreview(null);
      setPendingVoice(null);
    }
    setSending(false);
    setUploadingMedia(false);
  };

  const handleDelete = async (msg: ChatMessage) => {
    if (!user) return;
    const isOwn = msg.user_id === user.id;
    if (!isOwn && !canDeleteAny) return;

    if (isOwn) {
      const { error: updErr } = await supabase
        .from('chat_messages')
        .update({ deleted: true, deleted_by: user.id })
        .eq('id', msg.id);
      if (updErr) setError(updErr.message);
    } else {
      const { error: delErr } = await supabase
        .from('chat_messages')
        .delete()
        .eq('id', msg.id);
      if (delErr) setError(delErr.message);
    }
  };

  const onlineMembers = presence.filter((p) => p.status === 'online');
  const offlineMembers = presence.filter((p) => p.status !== 'online');

  const formatTime = (ts: string) => {
    const d = new Date(ts);
    return d.toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' });
  };

  const renderMessageBody = (body: string) => {
    const parts = body.split(/(@\w+)/g);
    return parts.map((part, i) => {
      if (part.startsWith('@')) {
        const handle = part.substring(1);
        return (
          <span key={i} className="font-semibold text-gold-400 hover:underline cursor-pointer">
            {part}
          </span>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-gold-500/30 border-t-gold-500" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="General Chat" subtitle="Real-time community messaging for all members" icon={<AtSign className="h-5 w-5" />} />

      {banned && (
        <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          You are currently banned from the community. You can read messages but cannot participate.
        </div>
      )}

      {timeoutActive && timeoutExpiry && (
        <div className="mb-4 rounded-lg border border-orange-500/30 bg-orange-500/10 p-3 text-sm text-orange-300">
          You are timed out from chat until {new Date(timeoutExpiry).toLocaleString()}.
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>
      )}

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[1fr_240px]">
        {/* Chat area */}
        <div className="panel flex flex-col" style={{ height: 'calc(100vh - 200px)', minHeight: '350px' }}>
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 scrollbar-thin space-y-3">
            {messages.length === 0 && (
              <div className="flex h-full items-center justify-center text-center text-sm text-ink-400">
                <div>
                  <AtSign className="mx-auto mb-2 h-8 w-8 text-ink-500" />
                  <p>No messages yet. Start the conversation!</p>
                </div>
              </div>
            )}
            {messages.map((msg) => {
              const isOwn = user?.id === msg.user_id;
              return (
                <div key={msg.id} className="group flex gap-3 animate-fade-up">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-ink-800">
                    {msg.avatar_url ? (
                      <img src={msg.avatar_url} alt={msg.handle} className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-xs font-bold text-white" style={{ color: msg.accent || '#d4a017' }}>
                        {msg.avatar_initials || msg.handle.substring(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">{msg.display_name || msg.handle}</span>
                      <span className="text-[10px] text-ink-400">{formatTime(msg.created_at)}</span>
                    </div>
                    {msg.reply_preview && (
                      <div className="mt-1 flex items-center gap-1.5 rounded-md border-l-2 border-gold-500/40 bg-white/[0.03] px-2 py-1 text-xs text-ink-400">
                        <Reply className="h-3 w-3 shrink-0" />
                        <span className="truncate">{msg.reply_preview}</span>
                      </div>
                    )}
                    {msg.deleted ? (
                      <p className="mt-1 text-sm italic text-ink-500">Message deleted</p>
                    ) : (
                      <>
                        {msg.body && (
                          <p className="mt-1 text-sm text-ink-100 break-words">{renderMessageBody(msg.body)}</p>
                        )}
                        {(messageMedia[msg.id] || []).map((att) => {
                          const url = publicUrl(att.storage_path);
                          if (att.mime_type.startsWith('video/')) {
                            return (
                              <video key={att.id} src={url} controls preload="metadata" className="mt-2 max-h-64 w-full max-w-xs rounded-lg border border-white/10" />
                            );
                          }
                          if (att.mime_type.startsWith('audio/')) {
                            return (
                              <div key={att.id} className="mt-2 flex items-center gap-2 rounded-lg border border-gold-500/20 bg-ink-900/60 px-3 py-2">
                                <Play className="h-4 w-4 shrink-0 text-gold-400" />
                                <audio src={url} controls className="h-8 w-full max-w-[220px]" preload="metadata" />
                              </div>
                            );
                          }
                          return (
                            <a key={att.id} href={url} target="_blank" rel="noopener noreferrer" className="mt-2 block">
                              <img src={url} alt={att.filename} loading="lazy" className="max-h-64 w-auto max-w-full rounded-lg border border-white/10 transition-transform hover:scale-[1.02]" />
                            </a>
                          );
                        })}
                      </>
                    )}
                    <div className="mt-1 flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100">
                      {!msg.deleted && (
                        <button
                          onClick={() => setReplyTo(msg)}
                          className="flex items-center gap-1 text-[10px] text-ink-400 hover:text-gold-400"
                        >
                          <Reply className="h-3 w-3" /> Reply
                        </button>
                      )}
                      {!msg.deleted && (isOwn || canDeleteAny) && (
                        <button
                          onClick={() => handleDelete(msg)}
                          className="flex items-center gap-1 text-[10px] text-ink-400 hover:text-red-400"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Reply preview */}
          {replyTo && (
            <div className="flex items-center gap-2 border-t border-white/5 px-4 py-2 text-xs text-ink-300">
              <ArrowLeft className="h-3 w-3 text-gold-400" />
              <span className="truncate flex-1">Replying to {replyTo.display_name}: {replyTo.body.substring(0, 60)}</span>
              <button onClick={() => setReplyTo(null)} className="text-ink-400 hover:text-white">
                <span className="text-xs">Cancel</span>
              </button>
            </div>
          )}

          {/* Mention suggestions */}
          {mentionQuery && mentionMembers.length > 0 && (
            <div className="border-t border-white/5 px-4 py-2">
              {mentionMembers.map((m) => (
                <button
                  key={m.handle}
                  onClick={() => insertMention(m.handle)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink-200 hover:bg-white/5"
                >
                  <AtSign className="h-3 w-3 text-gold-400" />
                  <span className="font-semibold text-white">{m.handle}</span>
                  <span className="text-ink-400">{m.display_name}</span>
                </button>
              ))}
            </div>
          )}

          {/* Pending media preview */}
          {(pendingFile || pendingVoice) && (
            <div className="flex items-center gap-2 border-t border-white/5 px-3 py-2">
              {pendingVoice ? (
                <span className="flex items-center gap-1.5 text-xs text-gold-300">
                  <Mic className="h-3.5 w-3.5" /> Voice message ({pendingVoice.duration}s)
                </span>
              ) : pendingFile && pendingPreview ? (
                <img src={pendingPreview} alt="Attachment preview" className="h-12 w-12 rounded border border-white/10 object-cover" />
              ) : pendingFile ? (
                <span className="truncate text-xs text-ink-300">{pendingFile.name} ({Math.round(pendingFile.size / 1024)} KB)</span>
              ) : null}
              <button
                onClick={() => { setPendingFile(null); setPendingPreview(null); setPendingVoice(null); }}
                className="ml-auto rounded p-1 text-ink-400 hover:bg-red-500/10 hover:text-red-400"
                title="Remove attachment"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Recording bar */}
          {recording && (
            <div className="flex items-center gap-3 border-t border-red-500/20 bg-red-500/5 px-3 py-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-red-300">
                <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                Recording {recordSeconds}s
              </span>
              <button onClick={() => stopRecording(false)} className="ml-auto flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-xs text-ink-300 hover:bg-white/5">
                <X className="h-3.5 w-3.5" /> Cancel
              </button>
              <button onClick={() => stopRecording(true)} className="flex items-center gap-1 rounded-md bg-gold-500 px-2 py-1 text-xs font-semibold text-black hover:bg-gold-400">
                <Square className="h-3.5 w-3.5" /> Stop & attach
              </button>
            </div>
          )}

          {/* Input */}
          <div className="flex items-center gap-2 border-t border-white/5 p-3">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={handleInputChange}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
              placeholder={banned || timeoutActive ? 'You cannot send messages right now…' : 'Type a message… use @ to mention someone'}
              disabled={banned || timeoutActive}
              className="input-field flex-1 disabled:opacity-50"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={handlePickFile}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={banned || timeoutActive || recording}
              className="btn-ghost shrink-0 p-2.5 disabled:opacity-40"
              title="Attach an image or video"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <button
              onClick={recording ? () => stopRecording(true) : startRecording}
              disabled={banned || timeoutActive || !!pendingVoice}
              className={cn(
                'btn-ghost shrink-0 p-2.5 disabled:opacity-40',
                recording && 'text-red-400',
              )}
              title={recording ? 'Recording…' : 'Record a voice message'}
            >
              {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              onClick={handleSend}
              disabled={sending || (!input.trim() && !pendingFile && !pendingVoice) || banned || timeoutActive || uploadingMedia}
              className="btn-gold shrink-0 disabled:opacity-40"
            >
              {sending || uploadingMedia ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Presence sidebar */}
        <div className="panel hidden flex-col lg:flex" style={{ maxHeight: 'calc(100vh - 200px)' }}>
          <div className="border-b border-white/5 p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-300">Members</h3>
            <p className="mt-0.5 text-[10px] text-ink-400">{onlineMembers.length} online · {offlineMembers.length} offline</p>
          </div>
          <div className="flex-1 overflow-y-auto p-2 scrollbar-thin">
            {onlineMembers.length > 0 && (
              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-green-400/80">Online</p>
            )}
            {onlineMembers.map((p) => {
              const mp = allProfilesRef.current.find((m) => m.id === p.user_id);
              return (
                <div key={p.user_id} className="flex items-center gap-2 rounded-md px-2 py-1.5">
                  <div className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-ink-800">
                    {mp?.avatar_url ? (
                      <img src={mp.avatar_url} alt={mp.handle} className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-[10px] font-bold" style={{ color: mp?.accent || '#d4a017' }}>
                        {mp?.avatar_initials || '??'}
                      </span>
                    )}
                    <Circle className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 fill-green-400 text-green-400" />
                  </div>
                  <span className="text-xs text-ink-200">{mp?.handle || 'Member'}</span>
                </div>
              );
            })}
            {offlineMembers.length > 0 && (
              <p className="mt-3 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-400">Offline</p>
            )}
            {offlineMembers.slice(0, 20).map((p) => {
              const mp = allProfilesRef.current.find((m) => m.id === p.user_id);
              return (
                <div key={p.user_id} className="flex items-center gap-2 rounded-md px-2 py-1.5">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/5 bg-ink-850">
                    {mp?.avatar_url ? (
                      <img src={mp.avatar_url} alt={mp.handle} className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-[10px] font-bold text-ink-400">
                        {mp?.avatar_initials || '??'}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-ink-400">{mp?.handle || 'Member'}</span>
                  <span className="ml-auto text-[9px] text-ink-500">{new Date(p.last_seen).toLocaleDateString()}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
