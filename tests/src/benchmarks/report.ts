import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { BenchmarkConfig, BenchmarkReport, MatrixCase, Measurement } from './types';
import { sourceEnvironment } from './environment';

interface ReportInput {
  config: BenchmarkConfig;
  measurements: Measurement[];
  matrix: MatrixCase[];
  qualitativeObservations: string[];
}

const require = createRequire(import.meta.url);
const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../server');
const serverRequire = createRequire(join(serverRoot, 'package.json'));

function packageVersion(packageName: string, packageRequire = require): string {
  let directory = dirname(packageRequire.resolve(packageName));
  for (;;) {
    const packagePath = join(directory, 'package.json');
    try {
      const packageJson = JSON.parse(readFileSync(packagePath, 'utf8')) as { name?: string; version?: string };
      if (packageJson.name === packageName) return packageJson.version ?? 'unknown';
    } catch {
      // Continue walking toward the package root.
    }
    const parent = dirname(directory);
    if (parent === directory) return 'unknown';
    directory = parent;
  }
}

export function writeReport(input: ReportInput): string {
  const { measurements, matrix, qualitativeObservations } = input;
  const { warmupTrials, trialCount, stress } = input.config;
  const report: BenchmarkReport = {
    metadata: {
      source: sourceEnvironment(),
      generatedAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      yjs: packageVersion('yjs'),
      hocuspocusProvider: packageVersion('@hocuspocus/provider'),
      hocuspocusServer: packageVersion('@hocuspocus/server', serverRequire),
      warmupTrials,
      trialCount,
      stress,
      convergenceDefinition: 'All replicas have byte-independent normalized Y.XmlFragment structure equality, including node types, attributes, text, and mark runs.',
    },
    measurements,
    testCaseMatrix: matrix,
    qualitativeObservations,
  };

  const reportDir = resolve(process.cwd(), 'reports');
  mkdirSync(reportDir, { recursive: true });
  const jsonPath = resolve(reportDir, 'benchmark-report.json');
  const markdownPath = resolve(reportDir, 'benchmark-report.md');
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const lines = [
    '# SyncWrite experiment report',
    '',
    `Generated: ${report.metadata.generatedAt}`,
    `Source: ${report.metadata.source.commit ?? 'unknown'} (dirty=${report.metadata.source.dirty ?? 'unknown'})`,
    `Hardware: ${report.metadata.source.cpuModel}; ${report.metadata.source.logicalCpuCount} logical CPUs; ${report.metadata.source.systemMemoryBytes} bytes RAM`,
    `Transport: ${report.metadata.source.transport}`,
    `Environment: ${report.metadata.node}, ${report.metadata.platform}`,
    `Libraries: Yjs ${report.metadata.yjs}, Hocuspocus provider ${report.metadata.hocuspocusProvider}, server ${report.metadata.hocuspocusServer}`,
    `Trials: ${trialCount} measured (+${warmupTrials} warm-up), stress=${stress}`,
    '',
    '## Measurements',
    '',
    '| Measurement | Scope | Metrics |',
    '|---|---|---|',
    ...measurements.map(
      (item) =>
        `| ${item.name} | ${item.scope} | ${Object.entries(item.metrics)
          .map(([key, value]) => `${key}=${typeof value === 'number' ? value.toFixed(3) : value}`)
          .join('<br>')} |`,
    ),
    '',
    '## Test-case matrix',
    '',
    '| Case | Clients | Expected | Actual | Pass | Reproduction |',
    '|---|---:|---|---|---|---|',
    ...matrix.map(
      (item) =>
        `| ${item.name} | ${item.clientCount} | ${item.expectedOutput} | ${item.actualOutput} | ${item.pass} | ${item.reproduction} |`,
    ),
    '',
    '## Qualitative observations',
    '',
    ...qualitativeObservations.map((observation) => `- ${observation}`),
    '',
    'Numerical measurements and qualitative merge observations are intentionally reported separately.',
  ];

  writeFileSync(markdownPath, `${lines.join('\n')}\n`, 'utf8');
  return markdownPath;
}
