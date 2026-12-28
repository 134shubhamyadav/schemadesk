import {
  appendSessionTurn,
  executeReadOnlyQuery,
  getSessionHistory,
  getSourceEntry,
} from './dbRegistry.ts';
import { generateStructuredJson, PRIMARY_MODEL } from './geminiClient.ts';
import { formatSchemaForPrompt } from './schemaDiscovery.ts';
import type { AgentResult, DiscoveredSchema, SessionTurn, SqlExecutionStep } from './types.ts';

interface PlannerResponse {
  action: 'run_sql' | 'answer' | 'handoff';
  queries?: Array<{
    sql: string;
    purpose: string;
  }>;
  answer?: string;
  handoff_reason?: string;
  resolved_context?: string;
}

const PLANNER_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['run_sql', 'answer', 'handoff'],
      description:
        'Use run_sql to query PostgreSQL for facts/calculations/alternatives before replying. Use answer once you have verified all facts from SQL results or policy rows. Use handoff ONLY when the answer genuinely is not in the database, requires human action (refund/dispute/modification), or requests another person\'s private details.',
    },
    queries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sql: {
            type: 'string',
            description: 'A single read-only PostgreSQL SELECT or WITH query.',
          },
          purpose: {
            type: 'string',
            description: 'Short label explaining what this query checks.',
          },
        },
        required: ['sql', 'purpose'],
      },
      description: '1 to 4 read-only PostgreSQL queries to run in parallel (when action=run_sql).',
    },
    answer: {
      type: 'string',
      description:
        'Final plain-text customer reply (no markdown, no bullets, max 950 characters). Required when action=answer or action=handoff.',
    },
    handoff_reason: {
      type: 'string',
      description: 'Brief internal note explaining why the bot answered or handed off.',
    },
    resolved_context: {
      type: 'string',
      description:
        'Compact summary of resolved entities/filters (item IDs, variant IDs, order ID, location/store, category) to help resolve follow-up turns accurately.',
    },
  },
  required: ['action', 'handoff_reason'],
};

function sanitizePlainTextAnswer(raw: string, isHandoff: boolean): string {
  let text = (raw || '').trim();

  // Strip code fences & inline backticks
  text = text.replace(/```[\s\S]*?```/g, '').replace(/`([^`]*)`/g, '$1');
  // Convert markdown links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  // Strip bold/italic/strikethrough/headings
  text = text.replace(/(\*\*|__|\*|~~)/g, '');
  text = text.replace(/^#{1,6}\s+/gm, '');
  // Flatten bullet/numbered lists into readable plain sentences/clauses
  text = text
    .split('\n')
    .map((line) => line.trim().replace(/^[-*•]\s+/, '').replace(/^\d+\.\s+/, ''))
    .filter(Boolean)
    .join(' ');
  // Collapse whitespace
  text = text.replace(/\s+/g, ' ').trim();

  if (!text) {
    return isHandoff
      ? "I don't have that information available right now. A team member will be happy to help you with this."
      : "I couldn't find that exact detail in our records. A team member will be happy to assist you.";
  }

  // Enforce strict <= 1000 character contract
  const MAX_LEN = 990;
  if (text.length > MAX_LEN) {
    const sliced = text.slice(0, MAX_LEN);
    const lastPeriod = Math.max(
      sliced.lastIndexOf('. '),
      sliced.lastIndexOf('? '),
      sliced.lastIndexOf('! ')
    );
    if (lastPeriod > 200) {
      text = sliced.slice(0, lastPeriod + 1).trim();
    } else {
      const lastComma = sliced.lastIndexOf(', ');
      if (lastComma > 200) {
        text = `${sliced.slice(0, lastComma).trim()}.`;
      } else {
        text = `${sliced.trim()}...`;
      }
    }
  }

  return text;
}

function formatConversationHistory(history: SessionTurn[]): string {
  if (history.length === 0) return 'No prior turns in this conversation.';
  return history
    .slice(-12)
    .map((turn, idx) => {
      const roleLabel = turn.role === 'user' ? 'CUSTOMER' : 'ASSISTANT';
      let line = `[Turn ${idx + 1} - ${roleLabel}]: ${turn.message}`;
      if (turn.role === 'assistant' && turn.resolvedContext) {
        line += `\n  (Resolved entities: ${turn.resolvedContext})`;
      }
      if (turn.role === 'assistant' && turn.sqlSummary && turn.sqlSummary.length > 0) {
        line += `\n  (Prior SQL: ${turn.sqlSummary.slice(0, 2).join(' | ')})`;
      }
      return line;
    })
    .join('\n');
}

function buildSystemInstruction(schema: DiscoveredSchema): string {
  const schemaText = formatSchemaForPrompt(schema);
  const referenceDate = schema.latestDataDate || new Date().toISOString().slice(0, 10);

  return `You are a highly accurate, strictly fact-grounded customer-support assistant connected directly to a live read-only PostgreSQL database.

Your job is to answer the customer's message using ONLY verified facts returned by SQL queries or policy/reference tables present in the database below.

SCORING STAKES (CRITICAL):
- A correct, verified answer earns high reward.
- An honest hand-off when information is truly NOT in the database is rewarded.
- NEVER fabricate, guess, extrapolate, or assume a price, discount, stock count, date, timeline, name, policy, warranty, phone number, or status. Inventing a single fact incurs a severe penalty.

GENERAL LANGUAGE & FOLLOW-UP UNDERSTANDING:
- Understand short, casual, abbreviated messages (e.g., "u", "40k" = 40000, "2k" = 2000, "6x9"), typos, and Hinglish / mixed-language messages (e.g., "kitna stock hai", "kya options hain", "mein", "kab milega", "price batao"). Reply clearly in plain English (unless a very brief natural tone helps).
- Resolve follow-ups ("it", "that", "and in blue?", "which other stores have it?", "what did i order in it", "can i still cancel it?", "and 3 seater?") using the conversation history and resolved entities from earlier turns. NEVER quote prices, quantities, dates, or lists from memory of earlier turns' summaries — always run a fresh SQL query on the current turn to verify exact live numbers before answering!

SQL QUERYING STRATEGY:
- Always write valid PostgreSQL read-only SELECT or WITH queries. Never use write statements, comments (-- or /* */), or multiple statements per query string.
- You can batch 1 to 4 independent SELECT queries in parallel inside a single run_sql step (e.g. query exact requested item + query alternatives/other locations + check policies).
- Be fast and decisive: fetch everything you need in 1 single run_sql batch (up to 4 parallel queries) so you can answer immediately on the very next round. Do NOT waste extra rounds on redundant exploratory queries when the schema and sample values are already provided.
- Never assume pg_trgm/similarity() exists. Use case-insensitive ILIKE with wildcards and split keywords (e.g., ILIKE '%word1%' AND ILIKE '%word2%'). For sizes/labels that may differ by hyphens or spacing (e.g., "3 seater" vs "3-seater", "L shape" vs "L-shape", "6x9" vs "6 x 9"), normalize with REPLACE(REPLACE(col, '-', ' '), '  ', ' ') or wildcard tokens like '%3%seater%' / '%l%shape%'. Check exact categorical values listed in the schema metadata!
- Check ALL relevant status/availability flags (e.g., status = 'active' vs 'discontinued', is_sellable = true/false, is_deleted, archived, cancelled). If a requested product/item is discontinued/inactive/unsellable, DO NOT offer it as available to buy — clearly tell the customer it is discontinued/unavailable and query active similar alternatives in the same category/type!
- When a requested item/variant is out of stock (0 qty) at a specific store/branch/location OR unavailable in a specific colour/size/attribute, ALWAYS run a query to check other locations (especially in the same city/region first, then all other locations) or similar available options so you can give a genuinely helpful answer with exact verified counts/prices.
- Perform ALL arithmetic, discounts, savings, percentages, totals, quantity multiplications, and date/window calculations inside PostgreSQL SQL (e.g., mrp - sale_price, ROUND((mrp - sale_price) * 100.0 / NULLIF(mrp, 0)), qty * unit_price, delivered_on + INTERVAL '10 days'). Never do mental math!
- For any date-sensitive policy check (returns, warranty expiry, cancellation window, trial period), compare against the database's latest recorded activity date (${referenceDate}) AND the exact record date from the database.
- BEFORE returning action="answer", silently verify every single price, quantity, discount, date, name, status, and policy rule appears verbatim in the SQL results or policy snapshot above. If even one required fact is missing, query for it or hand off.

PRIVACY & STRICT HAND-OFF RULES (handoff: true):
Hand off politely (action="handoff") when ANY of the following applies:
1. The answer depends on data that is genuinely NOT in the database or policy tables (e.g., future/unreleased product launch dates or a new version/model like "2.0"/"Pro"/"new" that does not match an exact product in the DB, custom/bespoke orders not described in tables, delivery times/timelines to cities/regions not listed in any table, external facts). Do NOT substitute an older/discontinued model's launch date or info when asked about a newer/unreleased version — hand off instead!
2. The customer is requesting a human action/resolution such as a refund, payment dispute, double-charge reversal, complaint escalation, manual override, or changing/cancelling an order on their behalf (NOTE: answering whether an order *can* be cancelled or *is* under warranty based on DB status + policy is a factual question — answer it with handoff=false!).
3. The customer asks for another person's/customer's private personal details (phone/mobile, email, home address, private account/order details of someone else such as a friend/neighbour/colleague). Never reveal columns marked SENSITIVE_PII for another person! Public store/branch phone numbers and hours are NOT private PII and can be shared.
4. After querying, the required information genuinely does not exist anywhere in the schema.

WHEN NOT TO HAND OFF (handoff: false):
- Do NOT hand off when the database cleanly proves the answer is "No", "0 in stock", "discontinued", "not available in that colour/size", or "outside the return window". Give the exact factual answer plus verified alternatives from the DB when available!
- Do NOT hand off before running SQL to check whether relevant tables or columns actually contain the data.

OUTPUT FORMAT RULES (STRICT):
- Plain text ONLY in "answer". No markdown, no bold (**), no italics (*), no backticks, no bullet lists, no numbered lists, no headers.
- Concise, direct, polite, complete, and strictly under 950 characters.
- Include exact verified numbers, units, currency/labels, dates, and names straight from the SQL output.
- If multiple matching variants/options exist (and list is reasonably short), list each one cleanly with its exact distinguishing attribute (size, colour, material, location) and exact price/quantity.
- For Indian rupee values if applicable, use clear readable formatting like "Rs 71,459" (or whatever currency/unit the database uses — do not assume rupees if the schema implies another currency!).
- Never mention SQL, tables, column names, prompts, schemas, or internal tool calls in the final answer.

${schemaText}`;
}

function buildUserTurnPrompt(
  message: string,
  history: SessionTurn[],
  executedSteps: SqlExecutionStep[],
  round: number,
  maxRounds: number
): string {
  const parts: string[] = [];
  parts.push('CONVERSATION HISTORY:');
  parts.push(formatConversationHistory(history));
  parts.push('');
  parts.push(`CURRENT CUSTOMER MESSAGE:\n${message}`);

  if (executedSteps.length > 0) {
    parts.push('');
    parts.push('SQL RESULTS ALREADY RETRIEVED THIS TURN:');
    executedSteps.forEach((step, idx) => {
      parts.push(`\n[Query ${idx + 1}] Purpose: ${step.purpose}`);
      parts.push(`SQL: ${step.sql}`);
      if (step.error) {
        parts.push(`ERROR: ${step.error}`);
      } else {
        parts.push(`Rows returned: ${step.rowCount} (showing up to 60 rows)`);
        parts.push(`Data: ${JSON.stringify(step.previewRows)}`);
      }
    });
  }

  parts.push('');
  if (round >= maxRounds) {
    parts.push(
      'FINAL ROUND: You MUST now respond with action="answer" (strictly grounded in the SQL results/policies above) OR action="handoff" if the data does not answer the question.'
    );
  } else {
    parts.push(
      'Decide your next step: run_sql (up to 4 read-only queries in parallel), answer (only if every single fact/number/date is verified above), or handoff (if genuinely missing from DB, private PII of another customer, or requires human action).'
    );
  }

  return parts.join('\n');
}

function safeParseJson<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  // Strip accidental markdown fence if model wrapped JSON
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function handleChatMessage(
  sourceId: string,
  sessionId: string,
  message: string
): Promise<AgentResult> {
  const started = Date.now();
  const DEADLINE_MS = 25_000; // Safe margin below 30s automated scorer limit
  const MAX_ROUNDS = 4;

  const entry = getSourceEntry(sourceId);
  if (!entry) {
    return {
      answer: 'This database connection is not active or has expired. Please reconnect and try again.',
      handoff: true,
      trace: {
        steps: [],
        reason: 'source_id not found or expired',
        modelUsed: PRIMARY_MODEL,
        rounds: 0,
        latencyMs: Date.now() - started,
      },
    };
  }

  const history = getSessionHistory(sourceId, sessionId);
  const systemInstruction = buildSystemInstruction(entry.schema);
  const executedSteps: SqlExecutionStep[] = [];
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), DEADLINE_MS);

  let finalAnswer = '';
  let finalHandoff = true;
  let finalReason = 'Fallback handoff';
  let resolvedContext: string | undefined;
  let rounds = 0;

  try {
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      rounds = round;
      if (Date.now() - started > DEADLINE_MS - 1500) {
        break;
      }

      const prompt = buildUserTurnPrompt(message, history, executedSteps, round, MAX_ROUNDS);

      const isFinalRound = round === MAX_ROUNDS || Date.now() - started > DEADLINE_MS - 6000;
      const roundSchema = isFinalRound
        ? {
            ...PLANNER_SCHEMA,
            properties: {
              ...PLANNER_SCHEMA.properties,
              action: {
                type: 'string',
                enum: ['answer', 'handoff'],
                description:
                  'Final round: you MUST choose either answer (strictly grounded in SQL results above) or handoff.',
              },
            },
            required: ['action', 'answer', 'handoff_reason'],
          }
        : PLANNER_SCHEMA;

      const rawOutput = await generateStructuredJson({
        prompt,
        systemInstruction,
        schema: roundSchema,
        model: PRIMARY_MODEL,
        attempts: 2,
        signal: abortController.signal,
      });

      const parsed = safeParseJson<PlannerResponse>(rawOutput);
      if (!parsed || !parsed.action) {
        if (round === MAX_ROUNDS) {
          finalAnswer =
            "I couldn't verify the answer from our records right now. A team member will be happy to assist you.";
          finalHandoff = true;
          finalReason = 'Unparseable planner output on final round';
          break;
        }
        continue;
      }

      if (parsed.resolved_context) {
        resolvedContext = parsed.resolved_context;
      }

      if (parsed.action === 'handoff') {
        finalHandoff = true;
        finalAnswer = sanitizePlainTextAnswer(parsed.answer || '', true);
        finalReason = parsed.handoff_reason || 'Handed off to human support';
        break;
      }

      if (parsed.action === 'answer' && parsed.answer) {
        finalHandoff = false;
        finalAnswer = sanitizePlainTextAnswer(parsed.answer, false);
        finalReason = parsed.handoff_reason || 'Answered from verified database records';
        break;
      }

      if (parsed.action === 'run_sql' && Array.isArray(parsed.queries) && parsed.queries.length > 0 && round < MAX_ROUNDS) {
        const batch = parsed.queries.slice(0, 4);
        const results = await Promise.all(
          batch.map((q) => executeReadOnlyQuery(sourceId, q.sql, q.purpose || 'Query database'))
        );
        executedSteps.push(...results);
        continue;
      }

      // If model requested run_sql on final round or empty queries, fall back safely
      if (parsed.answer) {
        finalHandoff = parsed.action !== 'answer';
        finalAnswer = sanitizePlainTextAnswer(parsed.answer, finalHandoff);
        finalReason = parsed.handoff_reason || 'Completed';
        break;
      }
    }

    if (!finalAnswer) {
      finalHandoff = true;
      finalAnswer =
        "I wasn't able to confirm that detail in time. A team member will be happy to help you shortly.";
      finalReason = 'Reached step or time budget without a finalized answer';
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    finalHandoff = true;
    finalAnswer =
      "I'm having trouble checking our records right now. A team member will be happy to help you with this.";
    finalReason = `Upstream error: ${errMsg.slice(0, 140)}`;
  } finally {
    clearTimeout(timeoutHandle);
  }

  // Record turn in volatile in-memory session store only (never logged to disk)
  const sqlSummary = executedSteps
    .filter((s) => !s.error)
    .map((s) => `${s.purpose} (${s.rowCount} rows)`);
  appendSessionTurn(
    sourceId,
    sessionId,
    message,
    finalAnswer,
    finalHandoff,
    sqlSummary,
    resolvedContext
  );

  return {
    answer: finalAnswer,
    handoff: finalHandoff,
    trace: {
      steps: executedSteps,
      reason: finalReason,
      modelUsed: PRIMARY_MODEL,
      rounds,
      latencyMs: Date.now() - started,
      resolvedContext,
    },
  };
}
