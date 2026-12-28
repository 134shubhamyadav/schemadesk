import { useState } from 'react';
import { Copy, Check, Link2, Terminal, FileCode2 } from 'lucide-react';

interface ApiContractViewProps {
  baseUrl: string;
  activeSourceId: string | null;
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
      )}
      {copied ? 'Copied' : label || 'Copy'}
    </button>
  );
}

export function ApiContractView({ baseUrl, activeSourceId }: ApiContractViewProps) {
  const resolvedBase = baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const connectCurl = `curl -X POST "${resolvedBase}/connect" \\
  -H "Content-Type: application/json" \\
  -d '{"db_url":"postgresql://readonly_user:password@host:5432/dbname"}'`;

  const chatCurl = `curl -X POST "${resolvedBase}/chat" \\
  -H "Content-Type: application/json" \\
  -d '{"source_id":"${activeSourceId || 'src_example'}","session_id":"s01","message":"Is the item in stock?"}'`;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-8">
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Automated Scorer API Contract
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
          Submit your live HTTPS base URL below (no trailing slash, no auth). The automated scorer
          appends <span className="font-mono text-slate-900">/connect</span> and{' '}
          <span className="font-mono text-slate-900">/chat</span> directly.
        </p>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Link2 className="h-4 w-4 text-blue-700" aria-hidden="true" />
            Base Endpoint URL
          </div>
          <CopyButton value={resolvedBase} label="Copy Base URL" />
        </div>
        <div className="px-5 py-4">
          <div className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-sm text-slate-900">
            {resolvedBase}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <span>POST {resolvedBase}/connect</span>
            <span aria-hidden="true">·</span>
            <span>POST {resolvedBase}/chat</span>
            <span aria-hidden="true">·</span>
            <span>GET {resolvedBase}/health</span>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="flex flex-col rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Terminal className="h-4 w-4 text-slate-600" aria-hidden="true" />
              1. Connect a Database
            </div>
            <CopyButton value={connectCurl} label="Copy cURL" />
          </div>
          <div className="flex-1 space-y-4 p-5 text-xs">
            <div className="flex items-center gap-2 text-slate-500">
              <span className="font-mono font-semibold text-blue-700">POST /connect</span>
              <span aria-hidden="true">·</span>
              <span>Timeout 60s</span>
            </div>
            <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3.5 font-mono text-[12px] leading-relaxed text-slate-800">
              {connectCurl}
            </pre>
            <div>
              <div className="mb-1.5 font-medium text-slate-700">200 OK Response</div>
              <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[12px] text-slate-800">
                {`{
  "source_id": "src_a1b2c3d4e5f6"
}`}
              </pre>
            </div>
          </div>
        </div>

        <div className="flex flex-col rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Terminal className="h-4 w-4 text-slate-600" aria-hidden="true" />
              2. Send a Customer Message
            </div>
            <CopyButton value={chatCurl} label="Copy cURL" />
          </div>
          <div className="flex-1 space-y-4 p-5 text-xs">
            <div className="flex items-center gap-2 text-slate-500">
              <span className="font-mono font-semibold text-blue-700">POST /chat</span>
              <span aria-hidden="true">·</span>
              <span>Timeout 30s (deadline 23.5s)</span>
            </div>
            <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3.5 font-mono text-[12px] leading-relaxed text-slate-800">
              {chatCurl}
            </pre>
            <div>
              <div className="mb-1.5 font-medium text-slate-700">200 OK Response</div>
              <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[12px] text-slate-800">
                {`{
  "answer": "Plain text, no markdown, max 1000 chars.",
  "handoff": false
}`}
              </pre>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-900">
          <FileCode2 className="h-4 w-4 text-slate-600" aria-hidden="true" />
          Contract Guarantees & Scoring Rubric
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Outcome / Requirement</th>
                <th className="px-5 py-3">Behavior</th>
                <th className="px-5 py-3 text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              <tr>
                <td className="px-5 py-3 font-medium text-slate-900">Correct answer</td>
                <td className="px-5 py-3 text-slate-600">
                  Verified from SQL rows and policy tables, plain text, no markdown, &le; 1000 chars
                </td>
                <td className="px-5 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                  +2
                </td>
              </tr>
              <tr>
                <td className="px-5 py-3 font-medium text-slate-900">Correct hand-off</td>
                <td className="px-5 py-3 text-slate-600">
                  Sets <span className="font-mono text-slate-900">handoff: true</span> when missing
                  from DB, refund/dispute, or other customer&apos;s private details
                </td>
                <td className="px-5 py-3 text-right font-mono font-semibold text-amber-700 tabular-nums">
                  +1
                </td>
              </tr>
              <tr>
                <td className="px-5 py-3 font-medium text-slate-900">Wrong, vague, or unnecessary hand-off</td>
                <td className="px-5 py-3 text-slate-600">
                  Avoided by distinct value profiling, status flag checks, and alternative lookups
                </td>
                <td className="px-5 py-3 text-right font-mono font-semibold text-slate-500 tabular-nums">
                  0
                </td>
              </tr>
              <tr>
                <td className="px-5 py-3 font-medium text-slate-900">Made-up fact</td>
                <td className="px-5 py-3 text-slate-600">
                  Prevented by SQL-only arithmetic, strict grounding prompt, and read-only DB access
                </td>
                <td className="px-5 py-3 text-right font-mono font-semibold text-red-700 tabular-nums">
                  -3
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
