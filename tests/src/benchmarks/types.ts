export interface WireMetrics {
  totalMessages: number;
  messagesIn: number;
  messagesOut: number;
  totalBytesIn: number;
  totalBytesOut: number;
}

export type NumericMetrics = Record<string, number>;

export interface Measurement {
  name: string;
  metrics: NumericMetrics;
  scope: string;
}

export interface MatrixCase {
  name: string;
  initialState: string;
  operations: string[];
  clientCount: number;
  workload: string;
  convergenceCondition: string;
  expectedOutput: string;
  actualOutput: string;
  pass: boolean;
  convergenceRatePercent: number;
  seed: number;
  reproduction: string;
}

export interface BenchmarkMetadata {
  source: ReturnType<typeof import('./environment').sourceEnvironment>;
  generatedAt: string;
  node: string;
  platform: string;
  yjs: string;
  hocuspocusProvider: string;
  hocuspocusServer: string;
  warmupTrials: number;
  trialCount: number;
  stress: boolean;
  convergenceDefinition: string;
}

export interface BenchmarkReport {
  metadata: BenchmarkMetadata;
  measurements: Measurement[];
  testCaseMatrix: MatrixCase[];
  qualitativeObservations: string[];
}

export interface BenchmarkConfig {
  trialCount: number;
  warmupTrials: number;
  stress: boolean;
  opCounts: number[];
}

export interface QualityCases {
  matrix: MatrixCase[];
  qualitativeObservations: string[];
}
