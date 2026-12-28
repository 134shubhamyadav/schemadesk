import { useMemo, useState } from 'react';
import { Database, GitFork, Lock, FileText, Search } from 'lucide-react';
import type { DiscoveredSchema } from '../types';

interface SchemaViewProps {
  schema: DiscoveredSchema | null;
  onOpenConnect: () => void;
}

export function SchemaView({ schema, onOpenConnect }: SchemaViewProps) {
  const [selectedTableName, setSelectedTableName] = useState<string>('');
  const [search, setSearch] = useState('');

  const filteredTables = useMemo(() => {
    if (!schema) return [];
    const q = search.trim().toLowerCase();
    if (!q) return schema.tables;
    return schema.tables.filter(
      (t) =>
        t.fullName.toLowerCase().includes(q) ||
        t.columns.some((c) => c.name.toLowerCase().includes(q))
    );
  }, [schema, search]);

  const activeTable = useMemo(() => {
    if (!schema || schema.tables.length === 0) return null;
    return (
      schema.tables.find((t) => t.fullName === selectedTableName) ||
      filteredTables[0] ||
      schema.tables[0]
    );
  }, [schema, selectedTableName, filteredTables]);

  if (!schema) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center justify-center px-6 py-24 text-center">
        <Database className="mb-4 h-8 w-8 text-slate-400" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-slate-900">No database connected yet</h2>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          Connect any PostgreSQL database to inspect the tables, columns, inferred relationships,
          categorical samples, policy snapshots, and privacy flags discovered automatically.
        </p>
        <button
          type="button"
          onClick={onOpenConnect}
          className="mt-6 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
        >
          Connect Database
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-57px)] flex-col">
      {/* Compact schema summary bar */}
      <div className="border-b border-slate-200 bg-slate-50 px-6 py-4">
        <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-6 sm:grid-cols-5">
          <div>
            <div className="text-xs text-slate-500">Database</div>
            <div className="mt-0.5 truncate font-mono text-sm font-semibold text-slate-900">
              {schema.databaseName}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Tables</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {schema.totalTables}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Relationships</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {schema.relationships.length}
              <span className="ml-1.5 text-xs font-normal text-slate-500">
                ({schema.relationships.filter((r) => r.inferred).length} inferred)
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Policy tables</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {schema.policyTables.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Latest activity date</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {schema.latestDataDate || 'Unknown'}
            </div>
          </div>
        </div>
      </div>

      {/* Main split explorer */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col md:flex-row">
        {/* Table list sidebar */}
        <aside className="w-full shrink-0 border-b border-slate-200 bg-white md:w-72 md:border-b-0 md:border-r">
          <div className="border-b border-slate-200 p-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter tables or columns..."
                className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto md:max-h-[calc(100vh-195px)]">
            {filteredTables.map((t) => {
              const isSelected = activeTable?.fullName === t.fullName;
              return (
                <button
                  key={t.fullName}
                  type="button"
                  onClick={() => setSelectedTableName(t.fullName)}
                  className={`flex w-full items-center justify-between border-b border-slate-100 px-4 py-3 text-left transition-colors ${
                    isSelected ? 'bg-blue-50/70 text-blue-900' : 'text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs font-semibold">{t.fullName}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                      <span className="tabular-nums">{t.columns.length} cols</span>
                      {t.isPolicyLike && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700">policy</span>
                        </>
                      )}
                      {t.isPersonEntity && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700">person</span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                    ~{t.estimatedRows.toLocaleString()}
                  </span>
                </button>
              );
            })}
            {filteredTables.length === 0 && (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                No matching tables or columns.
              </div>
            )}
          </div>
        </aside>

        {/* Active table detail */}
        <main className="min-w-0 flex-1 space-y-6 p-6">
          {activeTable && (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-mono text-lg font-semibold text-slate-900">
                    {activeTable.fullName}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="tabular-nums">
                      ~{activeTable.estimatedRows.toLocaleString()} rows
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{activeTable.columns.length} columns</span>
                    {activeTable.primaryKeys.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-700">
                          PK: {activeTable.primaryKeys.join(', ')}
                        </span>
                      </>
                    )}
                    {activeTable.isPolicyLike && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <FileText className="h-3 w-3" aria-hidden="true" />
                          Auto-snapshotted policy table
                        </span>
                      </>
                    )}
                    {activeTable.isPersonEntity && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Person entity (PII protected)
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Columns table */}
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                        <th className="px-4 py-2.5">Column</th>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5">Keys & Flags</th>
                        <th className="px-4 py-2.5">Discovered Values / Range</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeTable.columns.map((col) => {
                        const fk = activeTable.foreignKeys.find((r) => r.fromColumn === col.name);
                        return (
                          <tr key={col.name} className="hover:bg-slate-50/60">
                            <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                              {col.name}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-slate-600">{col.dataType}</td>
                            <td className="px-4 py-2.5 text-slate-600">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {col.isPrimaryKey && (
                                  <span className="font-mono font-semibold text-blue-700">PK</span>
                                )}
                                {fk && (
                                  <span className="inline-flex items-center gap-1 font-mono text-slate-700">
                                    <GitFork className="h-3 w-3 text-slate-400" aria-hidden="true" />
                                    {fk.toTable}.{fk.toColumn}
                                    {fk.inferred && (
                                      <span className="text-slate-400">(inferred)</span>
                                    )}
                                  </span>
                                )}
                                {col.isPii && (
                                  <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                                    <Lock className="h-3 w-3" aria-hidden="true" />
                                    PII
                                  </span>
                                )}
                                {!col.isPrimaryKey && !fk && !col.isPii && (
                                  <span className="text-slate-400">
                                    {col.isNullable ? 'nullable' : 'not null'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="max-w-md px-4 py-2.5 text-slate-600">
                              {col.sampleValues && col.sampleValues.length > 0 ? (
                                <span className="font-mono text-[11px] leading-relaxed">
                                  {col.sampleValues.slice(0, 12).join(', ')}
                                  {col.sampleValues.length > 12
                                    ? ` (+${col.sampleValues.length - 12} more)`
                                    : ''}
                                </span>
                              ) : col.minValue || col.maxValue ? (
                                <span className="font-mono text-[11px] tabular-nums">
                                  {col.minValue ?? '?'} to {col.maxValue ?? '?'}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Policy table live snapshot preview */}
              {activeTable.isPolicyLike &&
                activeTable.referenceRows &&
                activeTable.referenceRows.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Snapshotted Policy / Reference Rows
                    </h3>
                    <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
                      {activeTable.referenceRows.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-1 gap-2 px-4 py-3 text-xs sm:grid-cols-4">
                          {Object.entries(row).map(([k, v], eIdx) => (
                            <div
                              key={k}
                              className={
                                eIdx === Object.entries(row).length - 1 &&
                                Object.entries(row).length === 2
                                  ? 'sm:col-span-3'
                                  : ''
                              }
                            >
                              <span className="font-mono text-[11px] text-slate-400">{k}: </span>
                              <span className="text-slate-800">{String(v ?? '')}</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
