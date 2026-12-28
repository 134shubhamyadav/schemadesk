export interface ColumnInfo {
  name: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
  isPrimaryKey: boolean;
  defaultValue: string | null;
  isPii: boolean;
  sampleValues?: string[];
  minValue?: string;
  maxValue?: string;
}

export interface ForeignKeyInfo {
  constraintName: string;
  fromSchema: string;
  fromTable: string;
  fromColumn: string;
  toSchema: string;
  toTable: string;
  toColumn: string;
  inferred: boolean;
}

export interface TableInfo {
  schema: string;
  name: string;
  fullName: string;
  estimatedRows: number;
  columns: ColumnInfo[];
  primaryKeys: string[];
  foreignKeys: ForeignKeyInfo[];
  isPolicyLike: boolean;
  isPersonEntity: boolean;
  referenceRows?: Record<string, unknown>[];
}

export interface DiscoveredSchema {
  sourceId: string;
  connectedAt: string;
  databaseName: string;
  schemas: string[];
  tables: TableInfo[];
  relationships: ForeignKeyInfo[];
  policyTables: string[];
  piiColumns: { table: string; column: string }[];
  latestDataDate: string | null;
  totalTables: number;
  totalColumns: number;
  estimatedTotalRows: number;
}

export interface SqlExecutionStep {
  sql: string;
  purpose: string;
  rowCount: number;
  columns: string[];
  previewRows: Record<string, unknown>[];
  durationMs: number;
  error?: string;
}

export interface ChatTrace {
  steps: SqlExecutionStep[];
  reason: string;
  modelUsed: string;
  rounds: number;
  latencyMs: number;
  resolvedContext?: string;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  handoff?: boolean;
  timestamp: string;
  trace?: ChatTrace;
}

export interface ConnectedSourceSummary {
  sourceId: string;
  databaseName: string;
  connectedAt: string;
  totalTables: number;
  totalColumns: number;
  estimatedTotalRows: number;
  activeSessions: number;
}

export interface BenchmarkExample {
  no: number;
  session_id: string;
  turn: number;
  message: string;
  expected_answer: string;
  handoff: boolean;
  what_it_tests: string;
}

export interface GradeResult {
  points: -3 | 0 | 1 | 2;
  verdict: 'correct' | 'correct_handoff' | 'wrong_or_vague' | 'hallucination';
  explanation: string;
}

export interface BenchmarkRunRow {
  exampleNo: number;
  status: 'idle' | 'running' | 'done' | 'error';
  actualAnswer?: string;
  actualHandoff?: boolean;
  latencyMs?: number;
  sqlCount?: number;
  grade?: GradeResult;
  error?: string;
  trace?: ChatTrace;
}
