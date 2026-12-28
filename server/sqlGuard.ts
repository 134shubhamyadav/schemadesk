const FORBIDDEN_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'UPSERT',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'CREATE',
  'REPLACE',
  'GRANT',
  'REVOKE',
  'COPY',
  'CALL',
  'DO',
  'EXECUTE',
  'PREPARE',
  'DEALLOCATE',
  'SET',
  'RESET',
  'VACUUM',
  'ANALYZE',
  'REINDEX',
  'CLUSTER',
  'LOCK',
  'LISTEN',
  'NOTIFY',
  'UNLISTEN',
  'DISCARD',
  'CHECKPOINT',
  'EXPLAIN',
  'PG_SLEEP',
  'PG_READ_FILE',
  'PG_READ_BINARY_FILE',
  'PG_LS_DIR',
  'PG_STAT_FILE',
  'PG_EXECUTE_SERVER_PROGRAM',
  'PG_TERMINATE_BACKEND',
  'PG_CANCEL_BACKEND',
  'PG_ADVISORY_LOCK',
  'DBLINK',
  'LO_IMPORT',
  'LO_EXPORT',
  'LO_UNLINK',
  'SET_CONFIG',
  'INTO',
];

const FORBIDDEN_SCHEMAS_OR_TABLES = [
  'PG_AUTHID',
  'PG_SHADOW',
  'PG_ROLES',
  'PG_USER',
  'PG_USER_MAPPING',
  'PG_USER_MAPPINGS',
];

/**
 * Strips SQL string literals and dollar-quoted strings so keyword checks only
 * inspect executable SQL tokens (never failing on a word like "update" or
 * "delete" inside a quoted customer text filter).
 */
function stripLiteralsAndDetectComments(sql: string): {
  stripped: string;
  hasComments: boolean;
  hasUnclosedString: boolean;
  semicolonOutsideString: boolean;
} {
  let out = '';
  let i = 0;
  let hasComments = false;
  let hasUnclosedString = false;
  let semicolonOutsideString = false;
  const n = sql.length;

  while (i < n) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Single-line comment
    if (ch === '-' && next === '-') {
      hasComments = true;
      break;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      hasComments = true;
      break;
    }

    // Dollar-quoted string ($tag$...$tag$)
    if (ch === '$') {
      const match = sql.slice(i).match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (match) {
        const tag = match[0];
        const endIdx = sql.indexOf(tag, i + tag.length);
        if (endIdx === -1) {
          hasUnclosedString = true;
          break;
        }
        out += ' __STR__ ';
        i = endIdx + tag.length;
        continue;
      }
    }

    // Single-quoted string literal (handles '' escapes)
    if (ch === "'") {
      i += 1;
      let closed = false;
      while (i < n) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          closed = true;
          i += 1;
          break;
        }
        i += 1;
      }
      if (!closed) {
        hasUnclosedString = true;
        break;
      }
      out += ' __STR__ ';
      continue;
    }

    // Double-quoted identifier (preserve token text cleanly)
    if (ch === '"') {
      let ident = '';
      i += 1;
      let closed = false;
      while (i < n) {
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            ident += '"';
            i += 2;
            continue;
          }
          closed = true;
          i += 1;
          break;
        }
        ident += sql[i];
        i += 1;
      }
      if (!closed) {
        hasUnclosedString = true;
        break;
      }
      out += ` "${ident}" `;
      continue;
    }

    if (ch === ';') {
      // Allow a single trailing semicolon only
      const rest = sql.slice(i + 1).trim();
      if (rest.length > 0) {
        semicolonOutsideString = true;
      }
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return { stripped: out, hasComments, hasUnclosedString, semicolonOutsideString };
}

export interface SqlValidationResult {
  valid: boolean;
  sanitizedSql: string;
  error?: string;
}

export function validateReadOnlySql(rawSql: string, maxLimit = 100): SqlValidationResult {
  const trimmed = rawSql.trim();
  if (!trimmed) {
    return { valid: false, sanitizedSql: '', error: 'Empty SQL query.' };
  }

  const { stripped, hasComments, hasUnclosedString, semicolonOutsideString } =
    stripLiteralsAndDetectComments(trimmed);

  if (hasComments) {
    return { valid: false, sanitizedSql: '', error: 'SQL comments are not allowed.' };
  }

  if (hasUnclosedString) {
    return { valid: false, sanitizedSql: '', error: 'Unclosed string or identifier quote in SQL.' };
  }

  if (semicolonOutsideString) {
    return { valid: false, sanitizedSql: '', error: 'Multiple SQL statements are not allowed.' };
  }

  const withoutTrailingSemicolon = trimmed.replace(/;\s*$/, '').trim();
  const normalizedUpper = stripped.toUpperCase().replace(/\s+/g, ' ').trim();

  if (!/^(SELECT|WITH|VALUES)\b/.test(normalizedUpper)) {
    return {
      valid: false,
      sanitizedSql: '',
      error: 'Only read-only SELECT or WITH queries are allowed.',
    };
  }

  // Block SELECT ... INTO
  if (/\bINTO\b/.test(normalizedUpper)) {
    return { valid: false, sanitizedSql: '', error: 'SELECT INTO is not allowed.' };
  }

  // Block COMMENT ON and SECURITY DEFINER/INVOKER without blocking columns named "comment" or "security"
  if (/\bCOMMENT\s+ON\b/i.test(normalizedUpper)) {
    return { valid: false, sanitizedSql: '', error: 'COMMENT ON statements are not allowed.' };
  }
  if (/\bSECURITY\s+(DEFINER|INVOKER)\b/i.test(normalizedUpper)) {
    return { valid: false, sanitizedSql: '', error: 'SECURITY DEFINER/INVOKER clauses are not allowed.' };
  }

  for (const kw of FORBIDDEN_KEYWORDS) {
    if (kw === 'INTO') continue;
    const re = new RegExp(`\\b${kw}\\b`, 'i');
    if (re.test(normalizedUpper)) {
      // Allow "REPLACE" only if it is the safe built-in string function REPLACE(
      if (kw === 'REPLACE' && /\bREPLACE\s*\(/i.test(normalizedUpper)) {
        continue;
      }
      // Allow "SET" only if it is inside standard SQL expressions? No, block standalone SET.
      return {
        valid: false,
        sanitizedSql: '',
        error: `Forbidden SQL keyword or function detected: ${kw}.`,
      };
    }
  }

  for (const tbl of FORBIDDEN_SCHEMAS_OR_TABLES) {
    const re = new RegExp(`\\b${tbl}\\b`, 'i');
    if (re.test(normalizedUpper)) {
      return {
        valid: false,
        sanitizedSql: '',
        error: `Access to system credential catalog ${tbl} is not allowed.`,
      };
    }
  }

  // Append LIMIT if no top-level LIMIT clause exists to protect latency and memory
  let depth = 0;
  let topLevelSql = '';
  for (let i = 0; i < normalizedUpper.length; i++) {
    const c = normalizedUpper[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) topLevelSql += c;
  }
  const hasTopLevelLimit = /\bLIMIT\s+(\d+|ALL)\b/i.test(topLevelSql);
  const safeSql = hasTopLevelLimit
    ? withoutTrailingSemicolon
    : `${withoutTrailingSemicolon} LIMIT ${maxLimit}`;

  return { valid: true, sanitizedSql: safeSql };
}

/**
 * Safely quotes a PostgreSQL identifier (schema, table, or column name).
 */
export function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * Redacts credentials inside a PostgreSQL connection string for safe error display.
 */
export function sanitizeDbUrlForError(dbUrl: string): string {
  try {
    const u = new URL(dbUrl);
    if (u.password) u.password = '****';
    return u.toString();
  } catch {
    return 'postgresql://****';
  }
}

/**
 * Heuristically flags columns that likely contain sensitive personal details
 * or authentication secrets.
 */
export function isPiiColumnName(tableName: string, columnName: string): boolean {
  const c = columnName.toLowerCase();
  const t = tableName.toLowerCase();

  // Always flag auth/payment secrets regardless of table
  if (/(password|passwd|secret|token|api_?key|ssn|aadhaar|aadhar|pan_?(no|num|number)|passport|cvv|card_?(no|num|number)|bank_?acc|routing_?num|iban)/.test(c)) {
    return true;
  }

  // Public business location / store / branch tables expose public store phone/address
  const isStoreOrBranchTable = /(store|branch|location|outlet|office|warehouse|showroom|clinic|shop|company|business|venue|hub|center|centre)/.test(t)
    && !/(customer|user|client|member|patient|guest|employee|staff|student|passenger|rider|driver|applicant|lead|person|contact)/.test(t);

  if (isStoreOrBranchTable) {
    return false;
  }

  // On person/customer/account tables, flag personal contact & identity fields
  const isPersonTable = isPersonEntityTable(tableName);
  if (isPersonTable) {
    if (/(mobile|phone|tel|whatsapp|cell|email|e_?mail|home_?addr|street|address|dob|birth|national_?id|gov_?id|license)/.test(c)) {
      return true;
    }
  }

  return false;
}

export function isPersonEntityTable(tableName: string): boolean {
  const t = tableName.toLowerCase();
  return /(customer|customers|user|users|member|members|client|clients|patient|patients|guest|guests|subscriber|subscribers|account|accounts|employee|employees|staff|student|students|applicant|applicants|passenger|passengers|borrower|borrowers|donor|donors|profile|profiles|lead|leads|person|people|buyer|buyers|user_profile)/.test(t);
}
