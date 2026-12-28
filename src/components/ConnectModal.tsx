import { useState, type FormEvent } from 'react';
import { Database, Loader2, X, AlertCircle, ShieldCheck } from 'lucide-react';
import type { DiscoveredSchema } from '../types';

interface ConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: (schema: DiscoveredSchema) => void;
}

export function ConnectModal({ isOpen, onClose, onConnected }: ConnectModalProps) {
  const [dbUrl, setDbUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = dbUrl.trim();
    if (!trimmed) {
      setError('Enter a PostgreSQL connection string.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/console/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ db_url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not connect to database.');
        return;
      }
      setDbUrl('');
      onConnected(data.schema as DiscoveredSchema);
      onClose();
    } catch {
      setError('Network error while connecting to the server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
    >
      <div className="w-full max-w-xl rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-blue-700" aria-hidden="true" />
            <h2 id="connect-modal-title" className="text-base font-semibold text-slate-900">
              Connect PostgreSQL Database
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          <div>
            <label
              htmlFor="pg-connection-url"
              className="mb-1.5 block text-sm font-medium text-slate-800"
            >
              Connection string
            </label>
            <input
              id="pg-connection-url"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={dbUrl}
              onChange={(e) => setDbUrl(e.target.value)}
              placeholder="postgresql://readonly_user:password@host:5432/dbname?sslmode=require"
              className="w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Supports any PostgreSQL host (Neon, Supabase, RDS, Railway, Docker, or local). SSL
              negotiation is automatic. Credentials are held in memory only and never logged or
              saved to disk.
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>
              Strictly read-only: introspection and every query execute inside{' '}
              <span className="font-mono text-slate-800">BEGIN READ ONLY</span> with a 5-second
              timeout and SQL validation guards.
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span className="break-words">{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {loading ? 'Discovering schema...' : 'Connect & Discover'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
