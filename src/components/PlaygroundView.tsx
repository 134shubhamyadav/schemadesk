import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Send,
  RotateCcw,
  Database,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type { ChatMessageItem, DiscoveredSchema, SqlExecutionStep } from '../types';

interface PlaygroundViewProps {
  schema: DiscoveredSchema | null;
  onOpenConnect: () => void;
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
              Query {index + 1}: {step.purpose}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
              <span className={step.error ? 'text-red-700' : 'tabular-nums'}>
                {step.error ? 'Error' : `${step.rowCount} rows`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{step.durationMs} ms</span>
            </div>
          </div>
        </div>
      </button>

      {expanded && (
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
                  Showing first 8 of {step.rowCount} rows returned
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PlaygroundView({ schema, onOpenConnect }: PlaygroundViewProps) {
  const [sessionId, setSessionId] = useState('s01');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const selectedMessage = messages.find((m) => m.id === selectedMsgId && m.role === 'assistant') ||
    [...messages].reverse().find((m) => m.role === 'assistant') ||
    null;

  async function handleResetSession() {
    if (schema) {
      await fetch(`/api/console/sessions/${encodeURIComponent(schema.sourceId)}/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }
    setMessages([]);
    setSelectedMsgId(null);
    setError(null);
  }

  async function sendMessage(text: string) {
    if (!schema || !text.trim() || sending) return;
    const trimmed = text.trim();
    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);
    setError(null);

    try {
      const res = await fetch('/api/console/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_id: schema.sourceId,
          session_id: sessionId.trim() || 's01',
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
      setMessages((prev) => [...prev, assistantMsg]);
      setSelectedMsgId(assistantMsg.id);
    } catch {
      setError('Network error while contacting /api/console/chat.');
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
              Plug any PostgreSQL database into a grounded support bot.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              SchemaDesk inspects unknown schemas, keys, categorical values, and policy tables on
              connect, then answers multi-turn customer messages strictly from read-only SQL
              results—handing off honestly when facts are missing.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onOpenConnect}
                className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <Database className="h-4 w-4" aria-hidden="true" />
                Connect PostgreSQL
              </button>
            </div>
          </div>

          <div className="space-y-4 border-t border-slate-200 pt-6 md:col-span-2 md:border-l md:border-t-0 md:pl-8 md:pt-0">
            <div>
              <div className="text-xs font-semibold text-slate-900">Zero hardcoding</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Works across retail, clinics, SaaS, logistics, or any unfamiliar business database.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">Strict read-only guards</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Every generated query runs inside a read-only transaction with SQL validation and a
                5s timeout.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">Automated scorer ready</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Exposes exact <span className="font-mono text-slate-800">POST /connect</span> and{' '}
                <span className="font-mono text-slate-800">POST /chat</span> plain-text JSON routes.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto grid min-h-[calc(100vh-57px)] max-w-[1440px] grid-cols-1 lg:grid-cols-12">
      {/* Left: Live Multi-Turn Chat */}
      <section className="flex flex-col border-b border-slate-200 bg-white lg:col-span-7 lg:border-b-0 lg:border-r">
        {/* Session toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2.5">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono font-medium text-slate-700">{schema.databaseName}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <label htmlFor="session-id-input" className="text-slate-500">
              Session
            </label>
            <input
              id="session-id-input"
              type="text"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              className="w-24 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleResetSession}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear session
          </button>
        </div>

        {/* Message stream */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-6">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center py-16 text-center">
              <p className="text-sm font-medium text-slate-800">
                Ask any customer question against <span className="font-mono">{schema.databaseName}</span>
              </p>
              <p className="mt-1.5 max-w-md text-xs text-slate-500">
                Try short messages, typos, Hinglish, calculations, policy checks, follow-ups like
                &ldquo;and in blue?&rdquo;, or questions not in the data to verify hand-offs.
              </p>
              <div className="mt-5 flex max-w-lg flex-wrap justify-center gap-2">
                {[
                  schema.policyTables.length > 0
                    ? 'What policies or rules are listed?'
                    : `What tables are available in ${schema.databaseName}?`,
                  'List your locations or branches',
                  'What are your lowest-priced available options?',
                  'Can you give me a customer phone number?',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isSelected = selectedMessage?.id === msg.id;

            return (
              <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                <div
                  onClick={() => !isUser && setSelectedMsgId(msg.id)}
                  className={`max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed transition-colors ${
                    isUser
                      ? 'bg-slate-900 text-white'
                      : `cursor-pointer border ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/40 text-slate-900'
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
                            handoff: true
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            handoff: false
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{msg.text.length}/1000 chars</span>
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
              </div>
            );
          })}

          {sending && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" aria-hidden="true" />
                Querying database and verifying facts...
              </div>
            </div>
          )}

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
              placeholder="Ask a customer question (e.g. stock, price, order status, policy, follow-up)..."
              className="flex-1 rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Send
            </button>
          </div>
        </form>
      </section>

      {/* Right: Grounding & SQL Trace Inspector */}
      <aside className="flex flex-col bg-slate-50/60 lg:col-span-5">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-2.5">
          <h2 className="text-xs font-semibold text-slate-700">SQL & Grounding Trace</h2>
        </div>

        {!selectedMessage || !selectedMessage.trace ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <p className="text-xs font-medium text-slate-700">No reply selected yet</p>
            <p className="mt-1 max-w-xs text-xs text-slate-500">
              Send a message to inspect the exact read-only PostgreSQL queries, returned rows,
              timing, and hand-off rationale behind each reply.
            </p>
          </div>
        ) : (
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <div className="grid grid-cols-3 gap-4 border-b border-slate-200 pb-4 text-xs">
              <div>
                <div className="text-slate-500">Decision</div>
                <div
                  className={`mt-0.5 font-semibold ${
                    selectedMessage.handoff ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {selectedMessage.handoff ? 'Hand off' : 'Grounded reply'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">SQL queries</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedMessage.trace.steps.length}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Latency</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedMessage.trace.latencyMs} ms
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="font-medium text-slate-700">Decision note</div>
              <p className="leading-relaxed text-slate-600">{selectedMessage.trace.reason}</p>
            </div>

            {selectedMessage.trace.resolvedContext && (
              <div className="space-y-1.5 text-xs">
                <div className="font-medium text-slate-700">Tracked session context</div>
                <p className="rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-700">
                  {selectedMessage.trace.resolvedContext}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">Executed read-only queries</div>
              {selectedMessage.trace.steps.length === 0 ? (
                <div className="rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
                  No SQL query was needed (resolved directly from policy snapshot or hand-off rule).
                </div>
              ) : (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                  {selectedMessage.trace.steps.map((step, idx) => (
                    <SqlStepCard key={`${selectedMessage.id}_${idx}`} step={step} index={idx} />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
