import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Database } from 'lucide-react';
import { ApiContractView } from './components/ApiContractView';
import { BenchmarkView } from './components/BenchmarkView';
import { ConnectModal } from './components/ConnectModal';
import { OverviewView } from './components/OverviewView';
import { PlaygroundView } from './components/PlaygroundView';
import { SchemaView } from './components/SchemaView';
import type { DiscoveredSchema } from './types';

type ActiveTab = 'overview' | 'playground' | 'schema' | 'benchmark' | 'contract';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [isConnectOpen, setIsConnectOpen] = useState(false);
  const [schema, setSchema] = useState<DiscoveredSchema | null>(null);
  const [appUrl, setAppUrl] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/console/meta')
      .then((r) => r.json())
      .then(async (data) => {
        if (data.appUrl) setAppUrl(data.appUrl);
        if (typeof data.geminiConfigured === 'boolean') {
          setGeminiConfigured(data.geminiConfigured);
        }
        if (Array.isArray(data.sources) && data.sources.length > 0) {
          const latest = data.sources[data.sources.length - 1];
          const sRes = await fetch(`/api/console/sources/${encodeURIComponent(latest.sourceId)}/schema`);
          if (sRes.ok) {
            const sData = await sRes.json();
            if (sData.schema) setSchema(sData.schema);
          }
        }
      })
      .catch(() => {});
  }, []);

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'overview', label: 'Home' },
    { id: 'playground', label: 'Live Chat' },
    { id: 'schema', label: 'Data Map' },
    { id: 'benchmark', label: 'Accuracy Test' },
    { id: 'contract', label: 'Developers' },
  ];

  function handleLaunchTrackPrompt(prompt: string) {
    setQueuedPrompt(prompt);
    setActiveTab('playground');
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-white text-slate-900">
        {/* Strict 3-zone top bar with animated active underline */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-8 border-b border-slate-200 bg-white/95 px-6 py-3 backdrop-blur-sm">
          {/* Zone 1: Single-line wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-base font-semibold tracking-tight text-slate-900 transition-opacity hover:opacity-80 whitespace-nowrap shrink-0"
          >
            SchemaDesk
          </button>

          {/* Zone 2: Concise user-oriented single-line navigation */}
          <nav className="hidden items-center gap-6 md:flex" aria-label="Primary navigation">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <motion.span
                      layoutId="primary-nav-underline"
                      transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                      className="absolute inset-x-0 -bottom-[13px] h-0.5 bg-blue-700"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => setIsConnectOpen(true)}
              className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              {schema ? schema.databaseName : 'Connect Database'}
            </motion.button>
          </div>
        </header>

        {/* Mobile navigation strip */}
        <nav
          className="flex items-center gap-5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2 md:hidden"
          aria-label="Mobile navigation"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-blue-700' : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* API key missing banner */}
        {geminiConfigured === false && (
          <div className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-center text-xs text-amber-900">
            <span className="font-semibold">GEMINI_API_KEY</span> is not set in the server environment. Add it to{' '}
            <span className="font-mono">schemadesk/.env</span> and restart to enable live chat responses.
          </div>
        )}

        {/* Animated view transitions */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
          >
            {activeTab === 'overview' && (
              <OverviewView
                schema={schema}
                onOpenConnect={() => setIsConnectOpen(true)}
                onNavigate={setActiveTab}
                onLaunchTrackPrompt={handleLaunchTrackPrompt}
              />
            )}
            {activeTab === 'playground' && (
              <PlaygroundView
                schema={schema}
                onOpenConnect={() => setIsConnectOpen(true)}
                queuedPrompt={queuedPrompt}
                onConsumeQueuedPrompt={() => setQueuedPrompt(null)}
              />
            )}
            {activeTab === 'schema' && (
              <SchemaView schema={schema} onOpenConnect={() => setIsConnectOpen(true)} />
            )}
            {activeTab === 'benchmark' && (
              <BenchmarkView schema={schema} onOpenConnect={() => setIsConnectOpen(true)} />
            )}
            {activeTab === 'contract' && (
              <ApiContractView baseUrl={appUrl} activeSourceId={schema?.sourceId ?? null} />
            )}
          </motion.div>
        </AnimatePresence>

        <ConnectModal
          isOpen={isConnectOpen}
          onClose={() => setIsConnectOpen(false)}
          onConnected={(newSchema) => {
            setSchema(newSchema);
            setActiveTab('playground');
          }}
        />
      </div>
    </MotionConfig>
  );
}
