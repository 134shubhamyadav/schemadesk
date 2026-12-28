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

export interface SessionTurn {
  role: 'user' | 'assistant';
  message: string;
  handoff?: boolean;
  timestamp: string;
  sqlSummary?: string[];
  resolvedContext?: string;
}

export interface AgentResult {
  answer: string;
  handoff: boolean;
  trace: {
    steps: SqlExecutionStep[];
    reason: string;
    modelUsed: string;
    rounds: number;
    latencyMs: number;
    resolvedContext?: string;
  };
}

export interface StrictChatResponse {
  answer: string;
  handoff: boolean;
}

export interface StrictConnectResponse {
  source_id: string;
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
