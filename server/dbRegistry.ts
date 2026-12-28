import crypto from 'node:crypto';
import pg from 'pg';
import { discoverDatabaseSchema } from './schemaDiscovery.ts';
import { sanitizeDbUrlForError, validateReadOnlySql } from './sqlGuard.ts';
import type { DiscoveredSchema, SessionTurn, SqlExecutionStep } from './types.ts';

const { Pool } = pg;

interface SourceEntry {
  sourceId: string;
  pool: pg.Pool;
  schema: DiscoveredSchema;
  createdAt: number;
  lastUsedAt: number;
  sessions: Map<string, SessionTurn[]>;
}

const MAX_SOURCES = 40;
const SOURCE_IDLE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_SESSION_TURNS = 24; // 12 exchanges

const registry = new Map<string, SourceEntry>();

// Periodic cleanup of idle sources (no logging of DB data)
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of registry.entries()) {
    if (now - entry.lastUsedAt > SOURCE_IDLE_TTL_MS) {
      registry.delete(id);
      void entry.pool.end().catch(() => {});
    }
  }
}, 10 * 60 * 1000);
cleanupTimer.unref?.();

function parseAndValidateDbUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid PostgreSQL connection URL format.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('Connection URL must start with postgres:// or postgresql://.');
  }
  if (!parsed.hostname) {
    throw new Error('Connection URL is missing a database host.');
  }
  return parsed;
}

function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function createPool(dbUrl: string, useSsl: boolean): pg.Pool {
  // Strip sslmode from URL when explicitly controlling ssl object so node-postgres doesn't override
  const parsed = new URL(dbUrl);
  parsed.searchParams.delete('sslmode');

  return new Pool({
    connectionString: parsed.toString(),
    max: 6,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 12_000,
    statement_timeout: 8_000,
    query_timeout: 10_000,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  });
}

async function openWorkingPool(dbUrl: string, parsedUrl: URL): Promise<pg.Pool> {
  const sslMode = (parsedUrl.searchParams.get('sslmode') || '').toLowerCase();
  const forceDisableSsl = sslMode === 'disable';
  const preferSsl = !forceDisableSsl && !isLocalHost(parsedUrl.hostname);

  const primaryPool = createPool(dbUrl, preferSsl);
  try {
    const client = await primaryPool.connect();
    try {
      await client.query('SELECT 1');
    } finally {
      client.release();
    }
    return primaryPool;
  } catch (err) {
    await primaryPool.end().catch(() => {});
    const msg = err instanceof Error ? err.message : String(err);
    const shouldRetryOppositeSsl =
      !forceDisableSsl &&
      (/does not support SSL/i.test(msg) ||
        /no pg_hba\.conf entry.*no encryption/i.test(msg) ||
        /SSL/i.test(msg) ||
        /self[- ]signed/i.test(msg));

    if (!shouldRetryOppositeSsl) {
      throw new Error(
        `Could not connect to PostgreSQL (${sanitizeDbUrlForError(dbUrl)}): ${msg}`
      );
    }

    const fallbackPool = createPool(dbUrl, !preferSsl);
    try {
      const client = await fallbackPool.connect();
      try {
        await client.query('SELECT 1');
      } finally {
        client.release();
      }
      return fallbackPool;
    } catch (err2) {
      await fallbackPool.end().catch(() => {});
      const msg2 = err2 instanceof Error ? err2.message : String(err2);
      throw new Error(
        `Could not connect to PostgreSQL (${sanitizeDbUrlForError(dbUrl)}): ${msg2}`
      );
    }
  }
}

export async function connectDatabaseSource(dbUrl: string): Promise<DiscoveredSchema> {
  const parsed = parseAndValidateDbUrl(dbUrl);

  // Evict oldest idle source if over capacity
  if (registry.size >= MAX_SOURCES) {
    let oldestId: string | null = null;
    let oldestTime = Infinity;
    for (const [id, entry] of registry.entries()) {
      if (entry.lastUsedAt < oldestTime) {
        oldestTime = entry.lastUsedAt;
        oldestId = id;
      }
    }
    if (oldestId) {
      const old = registry.get(oldestId);
      registry.delete(oldestId);
      if (old) void old.pool.end().catch(() => {});
    }
  }

  const pool = await openWorkingPool(dbUrl, parsed);
  const sourceId = `src_${crypto.randomBytes(10).toString('hex')}`;
  const dbName = parsed.pathname.replace(/^\//, '') || 'postgres';

  try {
    const schema = await discoverDatabaseSchema(pool, sourceId, dbName);
    const now = Date.now();
    registry.set(sourceId, {
      sourceId,
      pool,
      schema,
      createdAt: now,
      lastUsedAt: now,
      sessions: new Map(),
    });
    return schema;
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  }
}

export function getSourceEntry(sourceId: string): SourceEntry | undefined {
  const entry = registry.get(sourceId);
  if (entry) {
    entry.lastUsedAt = Date.now();
  }
  return entry;
}

export async function disconnectDatabaseSource(sourceId: string): Promise<boolean> {
  const entry = registry.get(sourceId);
  if (!entry) return false;
  registry.delete(sourceId);
  entry.sessions.clear();
  await entry.pool.end().catch(() => {});
  return true;
}

export function listConnectedSources(): Array<{
  sourceId: string;
  databaseName: string;
  connectedAt: string;
  totalTables: number;
  totalColumns: number;
  estimatedTotalRows: number;
  activeSessions: number;
}> {
  return Array.from(registry.values()).map((e) => ({
    sourceId: e.sourceId,
    databaseName: e.schema.databaseName,
    connectedAt: e.schema.connectedAt,
    totalTables: e.schema.totalTables,
    totalColumns: e.schema.totalColumns,
    estimatedTotalRows: e.schema.estimatedTotalRows,
    activeSessions: e.sessions.size,
  }));
}

export function getSessionHistory(sourceId: string, sessionId: string): SessionTurn[] {
  const entry = getSourceEntry(sourceId);
  if (!entry) return [];
  return entry.sessions.get(sessionId) ?? [];
}

export function appendSessionTurn(
  sourceId: string,
  sessionId: string,
  userMessage: string,
  assistantMessage: string,
  handoff: boolean,
  sqlSummary?: string[],
  resolvedContext?: string
): void {
  const entry = getSourceEntry(sourceId);
  if (!entry) return;
  const history = entry.sessions.get(sessionId) ?? [];
  const nowIso = new Date().toISOString();
  history.push({ role: 'user', message: userMessage, timestamp: nowIso });
  history.push({
    role: 'assistant',
    message: assistantMessage,
    handoff,
    timestamp: nowIso,
    sqlSummary,
    resolvedContext,
  });
  if (history.length > MAX_SESSION_TURNS) {
    history.splice(0, history.length - MAX_SESSION_TURNS);
  }
  entry.sessions.set(sessionId, history);
}

export function clearSession(sourceId: string, sessionId: string): void {
  const entry = getSourceEntry(sourceId);
  if (!entry) return;
  entry.sessions.delete(sessionId);
}

/**
 * Executes a single LLM-generated SQL query safely inside a strictly
 * read-only PostgreSQL transaction with a 5s statement timeout.
 */
export async function executeReadOnlyQuery(
  sourceId: string,
  rawSql: string,
  purpose: string
): Promise<SqlExecutionStep> {
  const started = Date.now();
  const entry = getSourceEntry(sourceId);
  if (!entry) {
    return {
      sql: rawSql,
      purpose,
      rowCount: 0,
      columns: [],
      previewRows: [],
      durationMs: Date.now() - started,
      error: 'Unknown or expired source_id.',
    };
  }

  const check = validateReadOnlySql(rawSql, 100);
  if (!check.valid) {
    return {
      sql: rawSql,
      purpose,
      rowCount: 0,
      columns: [],
      previewRows: [],
      durationMs: Date.now() - started,
      error: check.error,
    };
  }

  let client: pg.PoolClient | null = null;
  try {
    client = await entry.pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '5000'");
    const result = await client.query(check.sanitizedSql);
    await client.query('ROLLBACK');

    const columns = result.fields.map((f) => f.name);
    const normalizedRows = result.rows.slice(0, 60).map((row) => {
      const clean: Record<string, unknown> = {};
      for (const col of columns) {
        const val = row[col];
        if (val instanceof Date) {
          clean[col] = val.toISOString().slice(0, 10);
        } else if (typeof val === 'bigint') {
          clean[col] = val.toString();
        } else {
          clean[col] = val;
        }
      }
      return clean;
    });

    return {
      sql: check.sanitizedSql,
      purpose,
      rowCount: result.rowCount ?? result.rows.length,
      columns,
      previewRows: normalizedRows,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      sql: check.sanitizedSql,
      purpose,
      rowCount: 0,
      columns: [],
      previewRows: [],
      durationMs: Date.now() - started,
      error: msg.slice(0, 260),
    };
  } finally {
    client?.release();
  }
}

export async function shutdownAllPools(): Promise<void> {
  const entries = Array.from(registry.values());
  registry.clear();
  await Promise.all(entries.map((e) => e.pool.end().catch(() => {})));
}
