import type { Pool } from 'pg';
import { isPersonEntityTable, isPiiColumnName, quoteIdent } from './sqlGuard.ts';
import type { ColumnInfo, DiscoveredSchema, ForeignKeyInfo, TableInfo } from './types.ts';

const EXCLUDED_SCHEMAS = `('pg_catalog', 'information_schema', 'pg_toast', 'auth', 'extensions', 'graphql', 'graphql_public', 'net', 'pgbouncer', 'realtime', 'storage', 'supabase_functions', 'supabase_migrations', 'vault', 'cron', 'pgsodium', 'pgsodium_masks')`;

function isLikelyCategorical(col: ColumnInfo, table: TableInfo): boolean {
  const dt = col.dataType.toLowerCase();
  const udt = col.udtName.toLowerCase();
  const name = col.name.toLowerCase();

  if (col.isPii || col.isPrimaryKey) return false;

  // On small non-person lookup tables (e.g. stores, branches, categories), sampling name/title
  // lets the planner know exact spellings immediately without wasting a SQL round.
  const isSmallLookup = table.estimatedRows > 0 && table.estimatedRows <= 25 && !table.isPersonEntity;
  if (isSmallLookup && (dt.includes('character') || dt === 'text' || udt === 'citext')) {
    if (/(name|title|city|state|region|status|type|mode|tier|category|cat|group|class|level|off|day|colour|color|size|material|kind|brand|unit|plan|role|channel|dept|department|zone|branch|store|location)/.test(name)) {
      return true;
    }
  }

  if (/(id|_id|sku|code|uuid|hash|url|uri|link|text|desc|note|comment|body|message|name|title|address|policy_text)/.test(name) && !/(status|type|mode|tier|category|cat|group|class|level|grade|state|city|region|country|off|day|colour|color|size|material|kind|gender|brand|unit|plan|role|channel|department|dept|specialty|cuisine|room_type|fuel|transmission|format|language|currency|payment)/.test(name)) {
    return false;
  }

  if (dt === 'boolean' || udt === 'bool') return true;
  if (dt === 'user-defined') return true; // Postgres enum
  if (dt.includes('character') || dt === 'text' || udt === 'citext') return true;
  return false;
}

function isDateLike(col: ColumnInfo): boolean {
  const dt = col.dataType.toLowerCase();
  return dt === 'date' || dt.startsWith('timestamp');
}

function normalizeTableBase(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('ies')) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith('sses')) return lower.slice(0, -2);
  if (lower.endsWith('s') && !lower.endsWith('ss')) return lower.slice(0, -1);
  return lower;
}

/**
 * Infers missing foreign key relationships when schemas omit explicit FK constraints
 * (e.g., spreadsheets imported directly into PostgreSQL).
 */
function inferImplicitRelationships(
  tables: TableInfo[],
  existing: ForeignKeyInfo[]
): ForeignKeyInfo[] {
  const existingPairs = new Set(
    existing.map((fk) => `${fk.fromSchema}.${fk.fromTable}.${fk.fromColumn}`)
  );

  // Build lookup from singularized table name / PK name -> table
  const byPkColumn = new Map<string, TableInfo[]>();
  const bySingularName = new Map<string, TableInfo>();

  for (const t of tables) {
    bySingularName.set(t.name.toLowerCase(), t);
    bySingularName.set(normalizeTableBase(t.name), t);
    if (t.primaryKeys.length === 1) {
      const pk = t.primaryKeys[0].toLowerCase();
      const arr = byPkColumn.get(pk) ?? [];
      arr.push(t);
      byPkColumn.set(pk, arr);
    }
  }

  const inferred: ForeignKeyInfo[] = [];

  for (const t of tables) {
    for (const col of t.columns) {
      const colLower = col.name.toLowerCase();
      const key = `${t.schema}.${t.name}.${col.name}`;
      if (existingPairs.has(key)) continue;

      // Skip single-column PK referencing itself
      if (t.primaryKeys.length === 1 && t.primaryKeys[0].toLowerCase() === colLower) {
        continue;
      }

      // Case 1: Exact match against another table's single primary key column (e.g., variant_id -> variants.variant_id)
      const matchingPkTables = byPkColumn.get(colLower);
      if (matchingPkTables && matchingPkTables.length === 1) {
        const target = matchingPkTables[0];
        if (target.fullName !== t.fullName) {
          inferred.push({
            constraintName: `inferred_${t.name}_${col.name}`,
            fromSchema: t.schema,
            fromTable: t.name,
            fromColumn: col.name,
            toSchema: target.schema,
            toTable: target.name,
            toColumn: target.primaryKeys[0],
            inferred: true,
          });
          existingPairs.add(key);
          continue;
        }
      }

      // Case 2: Pattern "<entity>_id" matching table "<entity>" or "<entities>" whose PK is "id" or "<entity>_id"
      if (colLower.endsWith('_id') && colLower.length > 3) {
        const stem = colLower.slice(0, -3);
        const target = bySingularName.get(stem) ?? bySingularName.get(normalizeTableBase(stem));
        if (target && target.fullName !== t.fullName && target.primaryKeys.length === 1) {
          inferred.push({
            constraintName: `inferred_${t.name}_${col.name}`,
            fromSchema: t.schema,
            fromTable: t.name,
            fromColumn: col.name,
            toSchema: target.schema,
            toTable: target.name,
            toColumn: target.primaryKeys[0],
            inferred: true,
          });
          existingPairs.add(key);
        }
      }
    }
  }

  return inferred;
}

/**
 * Introspects any unknown PostgreSQL database cleanly inside a read-only transaction.
 * Never hardcodes business names, table names, or column names.
 */
export async function discoverDatabaseSchema(
  pool: Pool,
  sourceId: string,
  databaseName: string
): Promise<DiscoveredSchema> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '8000'");

    // 1. Discover tables
    const tablesRes = await client.query<{
      table_schema: string;
      table_name: string;
      est_rows: string;
    }>(`
      SELECT
        n.nspname AS table_schema,
        c.relname AS table_name,
        GREATEST(c.reltuples::bigint, 0)::text AS est_rows
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p', 'v', 'm')
        AND n.nspname NOT IN ${EXCLUDED_SCHEMAS}
        AND n.nspname NOT LIKE 'pg_temp_%'
        AND n.nspname NOT LIKE 'pg_toast_temp_%'
      ORDER BY n.nspname, c.relname
    `);

    // 2. Discover columns
    const colsRes = await client.query<{
      table_schema: string;
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
      is_nullable: string;
      column_default: string | null;
      ordinal_position: number;
    }>(`
      SELECT
        table_schema,
        table_name,
        column_name,
        data_type,
        udt_name,
        is_nullable,
        column_default,
        ordinal_position
      FROM information_schema.columns
      WHERE table_schema NOT IN ${EXCLUDED_SCHEMAS}
        AND table_schema NOT LIKE 'pg_temp_%'
        AND table_schema NOT LIKE 'pg_toast_temp_%'
      ORDER BY table_schema, table_name, ordinal_position
    `);

    // 3. Discover primary keys
    const pkRes = await client.query<{
      table_schema: string;
      table_name: string;
      column_name: string;
    }>(`
      SELECT
        tc.table_schema,
        tc.table_name,
        kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
       AND tc.table_name = kcu.table_name
      WHERE tc.constraint_type = 'PRIMARY KEY'
        AND tc.table_schema NOT IN ${EXCLUDED_SCHEMAS}
      ORDER BY tc.table_schema, tc.table_name, kcu.ordinal_position
    `);

    // 4. Discover explicit foreign keys via pg_constraint (works reliably even for read-only users!)
    const fkRes = await client.query<{
      constraint_name: string;
      from_schema: string;
      from_table: string;
      from_column: string;
      to_schema: string;
      to_table: string;
      to_column: string;
    }>(`
      SELECT
        con.conname AS constraint_name,
        ns_from.nspname AS from_schema,
        cl_from.relname AS from_table,
        att_from.attname AS from_column,
        ns_to.nspname AS to_schema,
        cl_to.relname AS to_table,
        att_to.attname AS to_column
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class cl_from ON cl_from.oid = con.conrelid
      JOIN pg_catalog.pg_namespace ns_from ON ns_from.oid = cl_from.relnamespace
      JOIN pg_catalog.pg_class cl_to ON cl_to.oid = con.confrelid
      JOIN pg_catalog.pg_namespace ns_to ON ns_to.oid = cl_to.relnamespace
      JOIN LATERAL unnest(con.conkey, con.confkey) AS cols(from_attnum, to_attnum) ON TRUE
      JOIN pg_catalog.pg_attribute att_from ON att_from.attrelid = con.conrelid AND att_from.attnum = cols.from_attnum
      JOIN pg_catalog.pg_attribute att_to ON att_to.attrelid = con.confrelid AND att_to.attnum = cols.to_attnum
      WHERE con.contype = 'f'
        AND ns_from.nspname NOT IN ${EXCLUDED_SCHEMAS}
    `);

    // Assemble table objects
    const pkMap = new Map<string, Set<string>>();
    for (const row of pkRes.rows) {
      const k = `${row.table_schema}.${row.table_name}`;
      if (!pkMap.has(k)) pkMap.set(k, new Set());
      pkMap.get(k)!.add(row.column_name);
    }

    const explicitFks: ForeignKeyInfo[] = fkRes.rows.map((r) => ({
      constraintName: r.constraint_name,
      fromSchema: r.from_schema,
      fromTable: r.from_table,
      fromColumn: r.from_column,
      toSchema: r.to_schema,
      toTable: r.to_table,
      toColumn: r.to_column,
      inferred: false,
    }));

    const colsByTable = new Map<string, ColumnInfo[]>();
    for (const c of colsRes.rows) {
      const k = `${c.table_schema}.${c.table_name}`;
      if (!colsByTable.has(k)) colsByTable.set(k, []);
      const isPk = pkMap.get(k)?.has(c.column_name) ?? false;
      colsByTable.get(k)!.push({
        name: c.column_name,
        dataType: c.data_type,
        udtName: c.udt_name,
        isNullable: c.is_nullable === 'YES',
        isPrimaryKey: isPk,
        defaultValue: c.column_default,
        isPii: isPiiColumnName(c.table_name, c.column_name),
      });
    }

    const tables: TableInfo[] = [];
    const schemaSet = new Set<string>();
    const piiColumns: { table: string; column: string }[] = [];

    for (const tRow of tablesRes.rows) {
      const fullKey = `${tRow.table_schema}.${tRow.table_name}`;
      schemaSet.add(tRow.table_schema);
      const cols = colsByTable.get(fullKey) ?? [];
      if (cols.length === 0) continue;

      for (const col of cols) {
        if (col.isPii) {
          piiColumns.push({ table: fullKey, column: col.name });
        }
      }

      tables.push({
        schema: tRow.table_schema,
        name: tRow.table_name,
        fullName: tRow.table_schema === 'public' ? tRow.table_name : fullKey,
        estimatedRows: Number(tRow.est_rows) || 0,
        columns: cols,
        primaryKeys: Array.from(pkMap.get(fullKey) ?? []),
        foreignKeys: [],
        isPolicyLike: false,
        isPersonEntity: isPersonEntityTable(tRow.table_name),
      });
    }

    // Fill exact counts for small/medium tables where pg_class.reltuples may be 0 (e.g. freshly loaded DB before ANALYZE)
    for (const t of tables.slice(0, 40)) {
      if (t.estimatedRows > 500) continue;
      const fq = `${quoteIdent(t.schema)}.${quoteIdent(t.name)}`;
      try {
        const cntRes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${fq}`);
        t.estimatedRows = Number(cntRes.rows[0]?.cnt ?? t.estimatedRows);
      } catch {
        // Ignore individual table count failures (e.g., permission denied on a view)
      }
    }

    // Infer implicit relationships if explicit FK constraints are missing
    const inferredFks = inferImplicitRelationships(tables, explicitFks);
    const allRelationships = [...explicitFks, ...inferredFks];

    for (const rel of allRelationships) {
      const src = tables.find(
        (t) => t.schema === rel.fromSchema && t.name === rel.fromTable
      );
      if (src) src.foreignKeys.push(rel);
    }

    // Collect distinct sample values for categorical columns, date ranges, and detect small policy/reference tables
    const policyTables: string[] = [];
    let latestDataDate: string | null = null;

    // Run metadata profiling sequentially on the single read-only client to keep transaction state clean
    for (const t of tables.slice(0, 35)) {
      const fq = `${quoteIdent(t.schema)}.${quoteIdent(t.name)}`;

      // Detect small policy/FAQ/rules/config tables generically (name hint OR small row count with prose text)
      const nameHintsPolicy = /(polic|faq|rule|term|guideline|shipping|delivery_info|warranty_info|return_info|help|info|setting|config|hours|holiday)/.test(
        t.name.toLowerCase()
      );
      const hasLongTextCol = t.columns.some(
        (c) =>
          !c.isPii &&
          (c.dataType === 'text' || c.dataType.includes('character')) &&
          /(text|desc|detail|body|answer|value|rule|policy|content|note|info|summary)/.test(c.name.toLowerCase())
      );

      if (t.estimatedRows > 0 && t.estimatedRows <= 50 && !t.isPersonEntity && (nameHintsPolicy || hasLongTextCol)) {
        try {
          const safeCols = t.columns.filter((c) => !c.isPii).map((c) => quoteIdent(c.name));
          if (safeCols.length > 0) {
            const sampleRes = await client.query(
              `SELECT ${safeCols.join(', ')} FROM ${fq} LIMIT 50`
            );
            const avgTextLen = sampleRes.rows.reduce((acc, row) => {
              const len = Object.values(row).reduce<number>(
                (sum, v) => sum + (typeof v === 'string' ? v.length : 0),
                0
              );
              return acc + len;
            }, 0) / Math.max(sampleRes.rows.length, 1);

            if (nameHintsPolicy || avgTextLen >= 45) {
              t.isPolicyLike = true;
              t.referenceRows = sampleRes.rows;
              policyTables.push(t.fullName);
            }
          }
        } catch {
          // Ignore unreadable table
        }
      }

      // Skip sampling huge tables (> 250k rows) to keep /connect well under 60s
      if (t.estimatedRows === 0 || t.estimatedRows > 250000) continue;

      // Sample low-cardinality categorical values (cap at 12 columns per table)
      const catCols = t.columns.filter((c) => isLikelyCategorical(c, t) && !t.isPolicyLike).slice(0, 12);
      for (const col of catCols) {
        try {
          const cIdent = quoteIdent(col.name);
          const distRes = await client.query<{ val: string }>(`
            SELECT DISTINCT ${cIdent}::text AS val
            FROM ${fq}
            WHERE ${cIdent} IS NOT NULL
            LIMIT 26
          `);
          if (distRes.rows.length > 0 && distRes.rows.length <= 25) {
            col.sampleValues = distRes.rows
              .map((r) => String(r.val))
              .filter((v) => v.length <= 60);
          }
        } catch {
          // Skip unprofileable column
        }
      }

      // Capture date min/max for temporal grounding (helps know dataset snapshot date!)
      const dateCols = t.columns.filter((c) => isDateLike(c) && !c.isPii).slice(0, 4);
      for (const col of dateCols) {
        try {
          const cIdent = quoteIdent(col.name);
          const rangeRes = await client.query<{ min_d: string | null; max_d: string | null }>(`
            SELECT MIN(${cIdent})::text AS min_d, MAX(${cIdent})::text AS max_d
            FROM ${fq}
          `);
          const minD = rangeRes.rows[0]?.min_d?.slice(0, 10) ?? undefined;
          const maxD = rangeRes.rows[0]?.max_d?.slice(0, 10) ?? undefined;
          if (minD) col.minValue = minD;
          if (maxD) {
            col.maxValue = maxD;
            // Track latest observed past/current date (ignore far-future promised dates > 30 days ahead of max real activity)
            if (/(order|delivered|shipped|closed|completed|paid|created|booked|invoice|txn|transaction|visit|updated|restocked|opened|launched|event_date|recorded|published)/.test(col.name.toLowerCase())) {
              if (!latestDataDate || maxD > latestDataDate) {
                latestDataDate = maxD;
              }
            }
          }
        } catch {
          // Skip
        }
      }
    }

    await client.query('ROLLBACK');

    return {
      sourceId,
      connectedAt: new Date().toISOString(),
      databaseName,
      schemas: Array.from(schemaSet),
      tables,
      relationships: allRelationships,
      policyTables,
      piiColumns,
      latestDataDate,
      totalTables: tables.length,
      totalColumns: tables.reduce((s, t) => s + t.columns.length, 0),
      estimatedTotalRows: tables.reduce((s, t) => s + t.estimatedRows, 0),
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Formats the discovered schema cleanly as compact prompt context for Gemini.
 */
export function formatSchemaForPrompt(schema: DiscoveredSchema): string {
  const lines: string[] = [];
  lines.push(`DATABASE: ${schema.databaseName}`);
  if (schema.latestDataDate) {
    lines.push(`LATEST RECORDED ACTIVITY DATE (likely data snapshot date): ${schema.latestDataDate}`);
  }
  lines.push(`TABLES (${schema.tables.length}):`);

  for (const t of schema.tables) {
    const flags: string[] = [];
    if (t.isPolicyLike) flags.push('policy/reference table');
    if (t.isPersonEntity) flags.push('person/customer entity');
    const flagStr = flags.length ? ` [${flags.join(', ')}]` : '';
    lines.push(`\nTABLE ${t.fullName} (~${t.estimatedRows} rows)${flagStr}`);

    for (const c of t.columns) {
      const attrs: string[] = [c.dataType];
      if (c.isPrimaryKey) attrs.push('PK');
      if (!c.isNullable) attrs.push('NOT NULL');
      if (c.isPii) attrs.push('SENSITIVE_PII');
      const fk = t.foreignKeys.find((r) => r.fromColumn === c.name);
      if (fk) {
        const targetName = fk.toSchema === 'public' ? fk.toTable : `${fk.toSchema}.${fk.toTable}`;
        attrs.push(`FK -> ${targetName}.${fk.toColumn}${fk.inferred ? ' (inferred)' : ''}`);
      }
      let extra = '';
      if (c.sampleValues && c.sampleValues.length > 0) {
        extra += ` | values: ${c.sampleValues.slice(0, 20).map((v) => JSON.stringify(v)).join(', ')}`;
        if (c.sampleValues.length > 20) extra += `, ...(+${c.sampleValues.length - 20} more)`;
      }
      if (c.minValue || c.maxValue) {
        extra += ` | range: ${c.minValue ?? '?'}..${c.maxValue ?? '?'}`;
      }
      lines.push(`  - ${c.name} (${attrs.join(', ')})${extra}`);
    }

    if (t.isPolicyLike && t.referenceRows && t.referenceRows.length > 0) {
      lines.push(`  CONTENTS OF ${t.fullName}:`);
      for (const row of t.referenceRows.slice(0, 35)) {
        lines.push(`    ${JSON.stringify(row)}`);
      }
    }
  }

  return lines.join('\n');
}
