import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, Loader2, ChevronDown, ChevronRight, Database } from 'lucide-react';
import type { BenchmarkExample, BenchmarkRunRow, DiscoveredSchema } from '../types';

interface BenchmarkViewProps {
  schema: DiscoveredSchema | null;
  onOpenConnect: () => void;
}

type FilterMode = 'all' | 'standard' | 'handoff' | 'issues';

export function BenchmarkView({ schema, onOpenConnect }: BenchmarkViewProps) {
  const [examples, setExamples] = useState<BenchmarkExample[]>([]);
  const [loadingExamples, setLoadingExamples] = useState(true);
  const [results, setResults] = useState<Record<number, BenchmarkRunRow>>({});
  const [runningAll, setRunningAll] = useState(false);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [expandedNo, setExpandedNo] = useState<number | null>(null);
  const stopFlagRef = useRef(false);

  useEffect(() => {
    let active = true;
    fetch('/api/console/practice-examples')
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data.examples)) {
          setExamples(data.examples);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingExamples(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function runSingleExample(example: BenchmarkExample, benchPrefix: string) {
    if (!schema) return;
    setResults((prev) => ({
      ...prev,
      [example.no]: { exampleNo: example.no, status: 'running' },
    }));

    const sessionId = `${benchPrefix}_${example.session_id}`;
    try {
      const chatRes = await fetch('/api/console/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_id: schema.sourceId,
          session_id: sessionId,
          message: example.message,
        }),
      });
      const chatData = await chatRes.json();
      if (!chatRes.ok) {
        setResults((prev) => ({
          ...prev,
          [example.no]: {
            exampleNo: example.no,
            status: 'error',
            error: chatData.error || 'Chat request failed.',
          },
        }));
        return;
      }

      const gradeRes = await fetch('/api/console/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: example.message,
          expected_answer: example.expected_answer,
          expected_handoff: example.handoff,
          actual_answer: chatData.answer,
          actual_handoff: Boolean(chatData.handoff),
        }),
      });
      const gradeData = await gradeRes.json();

      setResults((prev) => ({
        ...prev,
        [example.no]: {
          exampleNo: example.no,
          status: 'done',
          actualAnswer: chatData.answer,
          actualHandoff: Boolean(chatData.handoff),
          latencyMs: chatData.trace?.latencyMs,
          sqlCount: chatData.trace?.steps?.length ?? 0,
          grade: gradeRes.ok ? gradeData : undefined,
          trace: chatData.trace,
        },
      }));
    } catch {
      setResults((prev) => ({
        ...prev,
        [example.no]: {
          exampleNo: example.no,
          status: 'error',
          error: 'Network error.',
        },
      }));
    }
  }

  async function handleRunAll() {
    if (!schema || examples.length === 0 || runningAll) return;
    stopFlagRef.current = false;
    setRunningAll(true);
    setResults({});
    const prefix = `bench_${Date.now()}`;

    // Run sequentially so multi-turn sessions execute in exact turn order
    for (const ex of examples) {
      if (stopFlagRef.current) break;
      await runSingleExample(ex, prefix);
    }
    setRunningAll(false);
  }

  function handleStop() {
    stopFlagRef.current = true;
    setRunningAll(false);
  }

  const stats = useMemo(() => {
    const done = Object.values(results).filter((r) => r.status === 'done' && r.grade);
    const totalPoints = done.reduce((s, r) => s + (r.grade?.points ?? 0), 0);
    const maxPossible = examples.reduce((s, ex) => s + (ex.handoff ? 1 : 2), 0);
    const doneMax = done.reduce((s, r) => {
      const ex = examples.find((e) => e.no === r.exampleNo);
      return s + (ex?.handoff ? 1 : 2);
    }, 0);
    const correct = done.filter((r) => r.grade?.verdict === 'correct').length;
    const correctHandoff = done.filter((r) => r.grade?.verdict === 'correct_handoff').length;
    const wrong = done.filter((r) => r.grade?.verdict === 'wrong_or_vague').length;
    const hallucinations = done.filter((r) => r.grade?.verdict === 'hallucination').length;
    const avgLatency =
      done.length > 0
        ? Math.round(done.reduce((s, r) => s + (r.latencyMs ?? 0), 0) / done.length)
        : 0;
    return {
      completed: done.length,
      totalPoints,
      maxPossible,
      doneMax,
      correct,
      correctHandoff,
      wrong,
      hallucinations,
      avgLatency,
    };
  }, [results, examples]);

  const filteredExamples = useMemo(() => {
    return examples.filter((ex) => {
      if (filter === 'standard') return !ex.handoff;
      if (filter === 'handoff') return ex.handoff;
      if (filter === 'issues') {
        const r = results[ex.no];
        return r?.grade && (r.grade.points === 0 || r.grade.points === -3);
      }
      return true;
    });
  }, [examples, filter, results]);

  if (!schema) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center justify-center px-6 py-24 text-center">
        <Database className="mb-4 h-8 w-8 text-slate-400" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-slate-900">Check answer accuracy before going live</h2>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          Connect your database to run 30 realistic customer questions—including follow-ups, casual
          typing, Hinglish, and safe hand-offs—and review every answer side by side.
        </p>
        <button
          type="button"
          onClick={onOpenConnect}
          className="mt-6 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
        >
          Connect Your Database
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Practice Accuracy Benchmark
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Executes all 30 multi-turn messages (including follow-ups, Hinglish, typos, and 5
            hand-offs) against <span className="font-mono text-slate-900">{schema.databaseName}</span>.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {runningAll ? (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              Stop Run
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunAll}
              disabled={examples.length === 0}
              className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Run All {examples.length} Cases
            </button>
          )}
        </div>
      </div>

      {/* Live rubric summary bar */}
      <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-6">
        <div>
          <div className="text-xs text-slate-500">Score</div>
          <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
            {stats.completed > 0 ? stats.totalPoints : '—'}
            {stats.completed > 0 && (
              <span className="ml-1 text-xs font-normal text-slate-500">/ {stats.doneMax}</span>
            )}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Completed</div>
          <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
            {stats.completed}
            <span className="ml-1 text-xs font-normal text-slate-500">/ {examples.length}</span>
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Correct (+2)</div>
          <div className="mt-0.5 font-mono text-lg font-semibold text-emerald-700 tabular-nums">
            {stats.correct}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Hand-offs (+1)</div>
          <div className="mt-0.5 font-mono text-lg font-semibold text-amber-700 tabular-nums">
            {stats.correctHandoff}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Wrong (0) / Made-up (-3)</div>
          <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
            {stats.wrong}
            <span className="mx-1 text-slate-300">/</span>
            <span className={stats.hallucinations > 0 ? 'text-red-700' : 'text-slate-900'}>
              {stats.hallucinations}
            </span>
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Avg latency</div>
          <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
            {stats.avgLatency > 0 ? `${stats.avgLatency} ms` : '—'}
          </div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-1">
          {(
            [
              { id: 'all', label: `All (${examples.length})` },
              { id: 'standard', label: `Answers (${examples.filter((e) => !e.handoff).length})` },
              { id: 'handoff', label: `Hand-offs (${examples.filter((e) => e.handoff).length})` },
              { id: 'issues', label: `Issues (${stats.wrong + stats.hallucinations})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Results table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loadingExamples ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading practice examples...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                  <th className="w-12 px-4 py-2.5">#</th>
                  <th className="w-24 px-4 py-2.5">Session</th>
                  <th className="px-4 py-2.5">Customer Message</th>
                  <th className="w-36 px-4 py-2.5">Tests</th>
                  <th className="w-28 px-4 py-2.5 text-right">Result</th>
                  <th className="w-24 px-4 py-2.5 text-right">Latency</th>
                  <th className="w-24 px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExamples.map((ex) => {
                  const row = results[ex.no];
                  const isExpanded = expandedNo === ex.no;
                  const pts = row?.grade?.points;

                  return (
                    <Fragment key={ex.no}>
                      <tr
                        onClick={() => setExpandedNo(isExpanded ? null : ex.no)}
                        className="cursor-pointer transition-colors hover:bg-slate-50"
                      >
                        <td className="px-4 py-3 font-mono text-slate-500 tabular-nums">
                          {ex.no}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600">
                          {ex.session_id} · t{ex.turn}
                        </td>
                        <td className="max-w-md px-4 py-3 text-slate-900">
                          <div className="flex items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown
                                className="h-3.5 w-3.5 shrink-0 text-slate-400"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="h-3.5 w-3.5 shrink-0 text-slate-400"
                                aria-hidden="true"
                              />
                            )}
                            <span className="truncate font-medium">{ex.message}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {ex.handoff ? 'Hand-off expected' : ex.what_it_tests}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          {row?.status === 'running' ? (
                            <span className="inline-flex items-center gap-1 text-blue-700">
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              Running
                            </span>
                          ) : row?.status === 'error' ? (
                            <span className="text-red-700">Error</span>
                          ) : row?.grade ? (
                            <span
                              className={
                                pts === 2
                                  ? 'text-emerald-700'
                                  : pts === 1
                                    ? 'text-amber-700'
                                    : pts === -3
                                      ? 'text-red-700'
                                      : 'text-slate-600'
                              }
                            >
                              {pts! > 0 ? `+${pts}` : pts}
                            </span>
                          ) : (
                            <span className="font-normal text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                          {row?.latencyMs ? `${row.latencyMs} ms` : '—'}
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={runningAll || row?.status === 'running'}
                            onClick={() => void runSingleExample(ex, 'single')}
                            className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                          >
                            Run
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr key={`${ex.no}_exp`} className="bg-slate-50/70">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                              <div>
                                <div className="text-[11px] font-semibold text-slate-500">
                                  Expected answer (handoff: {String(ex.handoff)})
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-slate-800">
                                  {ex.expected_answer}
                                </p>
                              </div>
                              <div>
                                <div className="text-[11px] font-semibold text-slate-500">
                                  Actual bot reply
                                  {row?.actualHandoff !== undefined
                                    ? ` (handoff: ${String(row.actualHandoff)})`
                                    : ''}
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-slate-900">
                                  {row?.actualAnswer || row?.error || 'Not run yet.'}
                                </p>
                                {row?.grade && (
                                  <p className="mt-2 text-[11px] text-slate-600">
                                    Verdict:{' '}
                                    <span className="font-medium text-slate-900">
                                      {row.grade.verdict}
                                    </span>{' '}
                                    — {row.grade.explanation}
                                  </p>
                                )}
                              </div>
                            </div>

                            {row?.trace && row.trace.steps.length > 0 && (
                              <div className="mt-4 space-y-1.5 border-t border-slate-200 pt-3">
                                <div className="text-[11px] font-semibold text-slate-500">
                                  SQL queries executed ({row.trace.steps.length})
                                </div>
                                {row.trace.steps.map((s, idx) => (
                                  <pre
                                    key={idx}
                                    className="overflow-x-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800"
                                  >
                                    {s.sql}
                                  </pre>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
