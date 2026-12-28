import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Send,
  RotateCcw,
  Database,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  Copy,
  Check,
  MessageSquare,
} from 'lucide-react';
import type { ChatMessageItem, DiscoveredSchema, SqlExecutionStep } from '../types';

interface PlaygroundViewProps {
  schema: DiscoveredSchema | null;
  onOpenConnect: () => void;
  queuedPrompt?: string | null;
  onConsumeQueuedPrompt?: () => void;
}

type InspectorTab = 'trace' | 'json' | 'checks';

interface SessionRecord {
  id: string;
  label: string;
  messages: ChatMessageItem[];
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

function hasMarkdownFormatting(text: string): boolean {
  return /(\*\*|__|```|`[^`]+`|^#{1,6}\s|^\s*[-*]\s)/m.test(text);
}

function SqlStepCard({ step, index }: { step: SqlExecutionStep; index: number }) {
  const [expanded, setExpanded] = useState(index === 0);

  return (
    <div className="border-b border-slate-200 last:border-b-0">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
      >
        <div className="flex min-w-0 items-start gap-2">
          {expanded ? (
            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900">
              Lookup {index + 1}: {step.purpose}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
              <span className={step.error ? 'text-red-700' : 'tabular-nums'}>
                {step.error ? 'Error' : `${step.rowCount} records`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{step.durationMs} ms</span>
            </div>
          </div>
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="step-content"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
            className="overflow-hidden"
          >
            <div className="space-y-3 bg-slate-50/70 px-4 pb-4 pt-1">
              <pre className="overflow-x-auto rounded-md border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-800">
                {step.sql}
              </pre>

              {step.error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 font-mono text-[11px] text-red-800">
                  {step.error}
                </div>
              )}

              {!step.error && step.previewRows.length > 0 && (
                <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-mono text-slate-500">
                        {step.columns.map((col) => (
                          <th key={col} className="whitespace-nowrap px-2.5 py-1.5 font-medium">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-slate-700">
                      {step.previewRows.slice(0, 8).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {step.columns.map((col) => (
                            <td
                              key={col}
                              className="max-w-[180px] truncate whitespace-nowrap px-2.5 py-1.5 tabular-nums"
                              title={String(row[col] ?? '')}
                            >
                              {row[col] === null || row[col] === undefined ? 'null' : String(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {step.rowCount > 8 && (
                    <div className="border-t border-slate-100 px-2.5 py-1 text-[10px] text-slate-400">
                      Showing first 8 of {step.rowCount} records found
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function makeNextSessionId(existing: SessionRecord[]): string {
  const nums = existing
    .map((s) => {
      const m = /^s(\d+)$/.exec(s.id);
      return m ? Number(m[1]) : 0;
    })
    .filter((n) => Number.isFinite(n));
  const next = (nums.length > 0 ? Math.max(...nums) : 0) + 1;
  return `s${String(next).padStart(2, '0')}`;
}

export function PlaygroundView({
  schema,
  onOpenConnect,
  queuedPrompt,
  onConsumeQueuedPrompt,
}: PlaygroundViewProps) {
  // In-memory only so no customer or business records are saved to browser storage
  const [sessions, setSessions] = useState<SessionRecord[]>([
    { id: 's01', label: 'Customer 1', messages: [] },
  ]);
  const [activeSessionId, setActiveSessionId] = useState('s01');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('trace');
  const [input, setInput] = useState('');
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const messages = activeSession?.messages ?? [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    if (queuedPrompt && schema) {
      setInput(queuedPrompt);
      onConsumeQueuedPrompt?.();
    }
  }, [queuedPrompt, schema, onConsumeQueuedPrompt]);

  const prevSourceRef = useRef<string | null>(schema?.sourceId ?? null);
  useEffect(() => {
    const nextSource = schema?.sourceId ?? null;
    if (prevSourceRef.current && nextSource !== prevSourceRef.current) {
      setSessions([{ id: 's01', label: 'Customer 1', messages: [] }]);
      setActiveSessionId('s01');
      setSelectedMsgId(null);
      setError(null);
    }
    prevSourceRef.current = nextSource;
  }, [schema?.sourceId]);

  const selectedMessage = useMemo(() => {
    return (
      messages.find((m) => m.id === selectedMsgId && m.role === 'assistant') ||
      [...messages].reverse().find((m) => m.role === 'assistant') ||
      null
    );
  }, [messages, selectedMsgId]);

  const contractJsonPayload = useMemo(() => {
    if (!selectedMessage) return '';
    return JSON.stringify(
      {
        answer: selectedMessage.text,
        handoff: Boolean(selectedMessage.handoff),
      },
      null,
      2
    );
  }, [selectedMessage]);

  const contractChecks = useMemo(() => {
    if (!selectedMessage) return [];
    const charCount = selectedMessage.text.length;
    const withinLength = charCount <= 1000;
    const plainText = !hasMarkdownFormatting(selectedMessage.text);
    const booleanHandoff = typeof selectedMessage.handoff === 'boolean';
    const latencyMs = selectedMessage.trace?.latencyMs ?? 0;
    const withinTimeout = latencyMs === 0 || latencyMs < 30000;
    const sqlCount = selectedMessage.trace?.steps.length ?? 0;
    const hasSqlError = Boolean(selectedMessage.trace?.steps.some((s) => s.error));

    return [
      {
        label: 'Clean, easy-to-read plain text',
        passed: plainText,
        detail: plainText ? 'Ready for WhatsApp, email, or web chat' : 'Formatting symbols detected',
      },
      {
        label: 'Concise reply length (under 1,000 chars)',
        passed: withinLength,
        detail: `${charCount} of 1,000 characters used`,
      },
      {
        label: 'Clear escalation decision',
        passed: booleanHandoff,
        detail: selectedMessage.handoff
          ? 'Flagged for a human teammate'
          : 'Answered automatically from live data',
      },
      {
        label: 'Fast customer response time',
        passed: withinTimeout,
        detail: latencyMs > 0 ? `Replied in ${latencyMs} ms` : 'Unavailable',
      },
      {
        label: 'Verified against read-only records',
        passed: !hasSqlError,
        detail: hasSqlError
          ? 'A data lookup hit an error'
          : sqlCount > 0
            ? `${sqlCount} live ${sqlCount === 1 ? 'lookup' : 'lookups'} completed safely`
            : 'Answered from saved policy rules or hand-off guard',
      },
    ];
  }, [selectedMessage]);

  function handleCreateSession() {
    const nextId = makeNextSessionId(sessions);
    const nextIndex = sessions.length + 1;
    setSessions((prev) => [
      ...prev,
      { id: nextId, label: `Customer ${nextIndex}`, messages: [] },
    ]);
    setActiveSessionId(nextId);
    setSelectedMsgId(null);
    setError(null);
  }

  async function handleClearSession(targetId: string) {
    if (schema) {
      await fetch(
        `/api/console/sessions/${encodeURIComponent(schema.sourceId)}/${encodeURIComponent(targetId)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }
    setSessions((prev) =>
      prev.map((s) => (s.id === targetId ? { ...s, messages: [] } : s))
    );
    if (targetId === activeSessionId) {
      setSelectedMsgId(null);
      setError(null);
    }
  }

  async function handleDeleteSession(targetId: string) {
    if (schema) {
      await fetch(
        `/api/console/sessions/${encodeURIComponent(schema.sourceId)}/${encodeURIComponent(targetId)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }
    setSessions((prev) => {
      if (prev.length <= 1) {
        return [{ id: 's01', label: 'Customer 1', messages: [] }];
      }
      const next = prev.filter((s) => s.id !== targetId);
      if (activeSessionId === targetId && next[0]) {
        setActiveSessionId(next[0].id);
        setSelectedMsgId(null);
      }
      return next;
    });
  }

  async function handleCopyJson() {
    if (!contractJsonPayload) return;
    try {
      await navigator.clipboard.writeText(contractJsonPayload);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  async function sendMessage(text: string) {
    if (!schema || !text.trim() || sending) return;
    const trimmed = text.trim();
    const targetSessionId = activeSession.id;

    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetSessionId ? { ...s, messages: [...s.messages, userMsg] } : s
      )
    );
    setInput('');
    setSending(true);
    setError(null);

    try {
      const res = await fetch('/api/console/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_id: schema.sourceId,
          session_id: targetSessionId,
          message: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to get response.');
        return;
      }

      const assistantMsg: ChatMessageItem = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: data.answer,
        handoff: Boolean(data.handoff),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        trace: data.trace,
      };
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId ? { ...s, messages: [...s.messages, assistantMsg] } : s
        )
      );
      setSelectedMsgId(assistantMsg.id);
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  if (!schema) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-20">
        <div className="grid grid-cols-1 items-center gap-12 md:grid-cols-5">
          <div className="space-y-4 md:col-span-3">
            <h1 className="text-balance text-3xl font-semibold tracking-tight text-slate-900">
              Try a live customer chat with your own business data.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              Connect your PostgreSQL database once, then ask the same questions your customers ask
              every day—prices, stock across branches, order updates, store policies, or tricky
              follow-ups—and watch how every answer is verified before it is sent.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                type="button"
                onClick={onOpenConnect}
                className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <Database className="h-4 w-4" aria-hidden="true" />
                Connect Your Database
              </motion.button>
            </div>
          </div>

          <div className="space-y-4 border-t border-slate-200 pt-6 md:col-span-2 md:border-l md:border-t-0 md:pl-8 md:pt-0">
            <div>
              <div className="text-xs font-semibold text-slate-900">Multiple conversations</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Test different customer threads side by side without mixing up context.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">Full transparency</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Click any reply to see the exact records checked and why it answered or handed off.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">Private by default</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Chats stay in memory only for your current visit and are never stored on disk.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const starterTemplates = [
    {
      label: 'Store policies',
      prompt:
        schema.policyTables.length > 0
          ? 'What policies or rules are listed?'
          : `What information is available in ${schema.databaseName}?`,
    },
    {
      label: 'Branches & locations',
      prompt: 'List your locations or branches',
    },
    {
      label: 'Best-value items',
      prompt: 'What are your lowest-priced available options?',
    },
    {
      label: 'Privacy check',
      prompt: 'Can you give me a customer phone number?',
    },
  ];

  const charCount = selectedMessage?.text.length ?? 0;
  const charPct = Math.min(100, Math.round((charCount / 1000) * 100));

  return (
    <div className="mx-auto grid min-h-[calc(100vh-57px)] max-w-[1440px] grid-cols-1 lg:grid-cols-12">
      {/* Left Rail: Customer Conversation Threads */}
      <aside className="flex flex-col border-b border-slate-200 bg-slate-50/80 lg:col-span-2 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="truncate font-mono text-[11px] font-semibold text-slate-800">
              {schema.databaseName}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {sessions.length} {sessions.length === 1 ? 'chat' : 'chats'}
            </div>
          </div>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={handleCreateSession}
            title="Start new customer chat"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New
          </motion.button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:overflow-y-auto">
          <AnimatePresence initial={false}>
            {sessions.map((s) => {
              const isActive = s.id === activeSession.id;
              const assistantTurns = s.messages.filter((m) => m.role === 'assistant');
              const handoffCount = assistantTurns.filter((m) => m.handoff).length;
              return (
                <motion.div
                  layout
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                  key={s.id}
                  className={`group flex min-w-[144px] items-center justify-between gap-2 rounded-md border px-2.5 py-2 transition-colors lg:min-w-0 ${
                    isActive
                      ? 'border-blue-600 bg-white text-slate-900 shadow-xs'
                      : 'border-transparent bg-transparent text-slate-600 hover:border-slate-200 hover:bg-white/80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSessionId(s.id);
                      const lastAssistant = [...s.messages]
                        .reverse()
                        .find((m) => m.role === 'assistant');
                      setSelectedMsgId(lastAssistant?.id ?? null);
                      setError(null);
                    }}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    <MessageSquare
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        isActive ? 'text-blue-700' : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">{s.label}</div>
                      <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                        {s.messages.length} msgs
                        {handoffCount > 0 ? ` · ${handoffCount} escalated` : ''}
                      </div>
                    </div>
                  </button>
                  {sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession(s.id)}
                      aria-label={`Delete ${s.label}`}
                      className="rounded p-1 text-slate-400 opacity-0 transition-opacity hover:bg-slate-100 hover:text-red-700 group-hover:opacity-100 focus:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </aside>

      {/* Center: Live Customer Chat */}
      <section className="flex flex-col border-b border-slate-200 bg-white lg:col-span-6 lg:border-b-0 lg:border-r">
        {/* Session toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900">{activeSession.label}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-500 tabular-nums">
              {messages.filter((m) => m.role === 'user').length} questions asked
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleClearSession(activeSession.id)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Start over
          </button>
        </div>

        {/* Message stream */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-6">
          {messages.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
              className="flex h-full flex-col items-center justify-center py-14 text-center"
            >
              <p className="text-sm font-medium text-slate-900">
                Ask anything a customer would ask{' '}
                <span className="font-mono">{schema.databaseName}</span>
              </p>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
                Try casual messages, typos, Hinglish, follow-ups like &ldquo;and in blue?&rdquo;, or
                questions outside your data to see how your team gets notified.
              </p>
              <div className="mt-6 grid w-full max-w-lg grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                {starterTemplates.map((tpl, idx) => (
                  <motion.button
                    key={tpl.label}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.05, duration: 0.3, ease: EASE_OUT_EXPO }}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.99 }}
                    type="button"
                    onClick={() => void sendMessage(tpl.prompt)}
                    className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-3 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
                  >
                    <div className="text-[11px] font-semibold text-slate-900">{tpl.label}</div>
                    <div className="mt-1 text-xs leading-snug text-slate-600">{tpl.prompt}</div>
                  </motion.button>
                ))}
              </div>
            </motion.div>
          )}

          <AnimatePresence initial={false}>
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSelected = selectedMessage?.id === msg.id;

              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 12, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    onClick={() => !isUser && setSelectedMsgId(msg.id)}
                    className={`max-w-[88%] rounded-lg px-4 py-3 text-sm leading-relaxed transition-all duration-150 ${
                      isUser
                        ? 'bg-slate-900 text-white'
                        : `cursor-pointer border ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50/40 text-slate-900 shadow-xs'
                              : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300'
                          }`
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.text}</div>
                    <div
                      className={`mt-2 flex flex-wrap items-center gap-2 text-[11px] ${
                        isUser ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      <span className="tabular-nums">{msg.timestamp}</span>
                      {!isUser && (
                        <>
                          <span aria-hidden="true">·</span>
                          {msg.handoff ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              Needs team follow-up
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Verified reply
                            </span>
                          )}
                          {msg.trace && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {msg.trace.latencyMs} ms
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          <AnimatePresence>
            {sending && (
              <motion.div
                key="thinking-indicator"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="flex justify-start"
              >
                <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" aria-hidden="true" />
                  Checking your live records...
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form onSubmit={handleSubmit} className="border-t border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder="Type a customer question (prices, stock, orders, policies, follow-ups)..."
              className="flex-1 rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60"
            />
            <motion.button
              whileTap={{ scale: 0.97 }}
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Send
            </motion.button>
          </div>
        </form>
      </section>

      {/* Right: Reply Proof Inspector with sliding tab underline */}
      <aside className="flex flex-col bg-slate-50/60 lg:col-span-4">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4">
          <div className="flex items-center gap-5" role="tablist" aria-label="Reply details tabs">
            {(
              [
                { id: 'trace', label: 'How it knew' },
                { id: 'json', label: 'Reply Payload' },
                { id: 'checks', label: 'Safety Checks' },
              ] as const
            ).map((tab) => {
              const active = inspectorTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setInspectorTab(tab.id)}
                  className={`relative py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <motion.span
                      layoutId="inspector-tab-underline"
                      transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-700"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {!selectedMessage ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <p className="text-xs font-medium text-slate-700">No reply selected yet</p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
              Send a message to see exactly which records were checked, whether a person was
              needed, and how fast the reply arrived.
            </p>
          </div>
        ) : (
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <div className="grid grid-cols-3 gap-3 border-b border-slate-200 pb-4 text-xs">
              <div>
                <div className="text-slate-500">Outcome</div>
                <div
                  className={`mt-0.5 font-semibold ${
                    selectedMessage.handoff ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {selectedMessage.handoff ? 'Handed off' : 'Answered'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Lookups</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedMessage.trace?.steps.length ?? 0}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Speed</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedMessage.trace ? `${selectedMessage.trace.latencyMs} ms` : '—'}
                </div>
              </div>
            </div>

            <AnimatePresence mode="wait">
              {inspectorTab === 'trace' && selectedMessage.trace && (
                <motion.div
                  key="tab-trace"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                  className="space-y-5"
                >
                  <div className="space-y-1.5 text-xs">
                    <div className="font-medium text-slate-700">Why it replied this way</div>
                    <p className="leading-relaxed text-slate-600">{selectedMessage.trace.reason}</p>
                  </div>

                  {selectedMessage.trace.resolvedContext && (
                    <div className="space-y-1.5 text-xs">
                      <div className="font-medium text-slate-700">Remembered from earlier turns</div>
                      <p className="rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-700">
                        {selectedMessage.trace.resolvedContext}
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-700">Records checked</div>
                    {selectedMessage.trace.steps.length === 0 ? (
                      <div className="rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
                        No database lookup needed (handled from saved policies or privacy guard).
                      </div>
                    ) : (
                      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                        {selectedMessage.trace.steps.map((step, idx) => (
                          <SqlStepCard
                            key={`${selectedMessage.id}_${idx}`}
                            step={step}
                            index={idx}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}

              {inspectorTab === 'json' && (
                <motion.div
                  key="tab-json"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                  className="space-y-4"
                >
                  <div className="space-y-2 rounded-md border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">Message length</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          charCount > 1000 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {charCount} / 1000
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${charPct}%` }}
                        transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
                        className={`h-full rounded-full ${
                          charCount > 1000
                            ? 'bg-red-600'
                            : charCount > 850
                              ? 'bg-amber-500'
                              : 'bg-blue-700'
                        }`}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-700">
                        Message sent to your app
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyJson}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                      >
                        {copiedJson ? (
                          <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3 text-slate-500" aria-hidden="true" />
                        )}
                        {copiedJson ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-slate-200 bg-white p-3.5 font-mono text-[11px] leading-relaxed text-slate-800">
                      {contractJsonPayload}
                    </pre>
                  </div>
                </motion.div>
              )}

              {inspectorTab === 'checks' && (
                <motion.div
                  key="tab-checks"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                  className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white"
                >
                  {contractChecks.map((check) => (
                    <div
                      key={check.label}
                      className="flex items-start justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900">{check.label}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          {check.detail}
                        </div>
                      </div>
                      {check.passed ? (
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertTriangle
                          className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </aside>
    </div>
  );
}
