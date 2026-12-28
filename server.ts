import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { handleChatMessage } from './server/agent.ts';
import {
  clearSession,
  connectDatabaseSource,
  disconnectDatabaseSource,
  getSessionHistory,
  getSourceEntry,
  listConnectedSources,
  shutdownAllPools,
} from './server/dbRegistry.ts';
import { gradeBenchmarkResponse } from './server/evaluator.ts';
import type {
  StrictChatResponse,
  StrictConnectResponse,
} from './server/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');

// Public scoring endpoints accept cross-origin JSON POSTs without auth per challenge contract
app.use(
  cors({
    origin: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
  })
);
app.use(express.json({ limit: '256kb' }));
app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && (err.type === 'entity.parse.failed' || err.status === 400)) {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  next(err);
});

// Validation schemas matching exact challenge contract
const connectSchema = z.object({
  db_url: z.string().min(10, 'db_url is required'),
});

const chatSchema = z.object({
  source_id: z.string().min(1, 'source_id is required'),
  session_id: z.string().min(1, 'session_id is required'),
  message: z.string().min(1, 'message is required').max(2000),
});

const debugGradeSchema = z.object({
  message: z.string().min(1),
  expected_answer: z.string().min(1),
  expected_handoff: z.boolean(),
  actual_answer: z.string().min(1),
  actual_handoff: z.boolean(),
});

// =========================================================================
// OFFICIAL EKAM AI BUILD SPRINT API CONTRACT
//   POST /connect  -> { "source_id": "..." }
//   POST /chat     -> { "answer": "...", "handoff": true | false }
// =========================================================================

app.post('/connect', async (req, res) => {
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request body. Expected {"db_url": "postgresql://..."}.' });
    return;
  }

  try {
    const schema = await connectDatabaseSource(parsed.data.db_url);
    const payload: StrictConnectResponse = {
      source_id: schema.sourceId,
    };
    res.status(200).type('application/json').json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Database connection failed.';
    res.status(400).json({ error: msg });
  }
});

app.post('/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid request body. Expected {"source_id": "...", "session_id": "...", "message": "..."}.',
    });
    return;
  }

  const { source_id, session_id, message } = parsed.data;
  try {
    const result = await handleChatMessage(source_id, session_id, message);

    // Strict contract: plain text answer (<= 1000 chars), boolean handoff, exact field names
    const payload: StrictChatResponse = {
      answer: String(result.answer).slice(0, 1000),
      handoff: Boolean(result.handoff),
    };
    res.status(200).type('application/json').json(payload);
  } catch {
    const fallback: StrictChatResponse = {
      answer: "I'm having trouble checking our records right now. A team member will be happy to help you with this.",
      handoff: true,
    };
    res.status(200).type('application/json').json(fallback);
  }
});

// Lightweight health check (no database details exposed)
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// =========================================================================
// CONSOLE INSPECTOR & BENCHMARK API (/api/console/*)
// Used strictly by the interactive web console UI.
// =========================================================================

app.get('/api/console/meta', (_req, res) => {
  const baseUrl =
    process.env.APP_URL && !process.env.APP_URL.includes('MY_APP_URL')
      ? process.env.APP_URL.replace(/\/+$/, '')
      : '';
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  res.json({
    appUrl: baseUrl,
    geminiConfigured: Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY'),
    sources: listConnectedSources(),
  });
});

app.post('/api/console/connect', async (req, res) => {
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid PostgreSQL connection string.' });
    return;
  }
  try {
    const schema = await connectDatabaseSource(parsed.data.db_url);
    res.status(200).json({ source_id: schema.sourceId, schema });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed.';
    res.status(400).json({ error: msg });
  }
});

app.get('/api/console/sources/:sourceId/schema', (req, res) => {
  const entry = getSourceEntry(req.params.sourceId);
  if (!entry) {
    res.status(404).json({ error: 'Source not found or expired.' });
    return;
  }
  res.json({ schema: entry.schema });
});

app.delete('/api/console/sources/:sourceId', async (req, res) => {
  const removed = await disconnectDatabaseSource(req.params.sourceId);
  res.json({ removed });
});

app.post('/api/console/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Missing source_id, session_id, or message.' });
    return;
  }
  const { source_id, session_id, message } = parsed.data;
  const result = await handleChatMessage(source_id, session_id, message);
  res.status(200).json(result);
});

app.get('/api/console/sessions/:sourceId/:sessionId', (req, res) => {
  const history = getSessionHistory(req.params.sourceId, req.params.sessionId);
  res.json({ history });
});

app.delete('/api/console/sessions/:sourceId/:sessionId', (req, res) => {
  clearSession(req.params.sourceId, req.params.sessionId);
  res.json({ cleared: true });
});

app.get('/api/console/practice-examples', (_req, res) => {
  const candidates = [
    path.resolve(__dirname, 'public/assets/aistudio/practice_examples_bdf86bc1.json'),
    path.resolve(process.cwd(), 'public/assets/aistudio/practice_examples_bdf86bc1.json'),
    path.resolve(__dirname, '../public/assets/aistudio/practice_examples_bdf86bc1.json'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const examples = JSON.parse(raw);
        res.json({ examples });
        return;
      } catch {
        break;
      }
    }
  }
  res.json({ examples: [] });
});

app.post('/api/console/grade', async (req, res) => {
  const parsed = debugGradeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid grading payload.' });
    return;
  }
  const grade = await gradeBenchmarkResponse({
    message: parsed.data.message,
    expectedAnswer: parsed.data.expected_answer,
    expectedHandoff: parsed.data.expected_handoff,
    actualAnswer: parsed.data.actual_answer,
    actualHandoff: parsed.data.actual_handoff,
  });
  res.json(grade);
});

export { app };

// Mount Vite middleware in dev or serve static dist in production (skipped on Vercel serverless)
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '.');
    const candidateDist = fs.existsSync(path.join(distDir, 'index.html'))
      ? distDir
      : path.resolve(__dirname, 'dist');
    app.use(express.static(candidateDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(candidateDist, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = async () => {
    server.close();
    await shutdownAllPools();
    process.exit(0);
  };
  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

if (!process.env.VERCEL) {
  void startServer();
}
