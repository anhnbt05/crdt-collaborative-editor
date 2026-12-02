import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { collectQualityCases } from './quality-cases';
import { runMeasurements } from './measurements';
import { writeReport } from './report';
import { startBenchmarkServer } from './runtime';
import type { BenchmarkConfig } from './types';

const stress = process.env.BENCHMARK_STRESS === '1';
const config: BenchmarkConfig = {
  trialCount: Number(process.env.BENCHMARK_TRIALS ?? 15),
  warmupTrials: Number(process.env.BENCHMARK_WARMUP ?? 2),
  stress,
  opCounts: stress ? [1000, 10000] : [1000],
};

async function main(): Promise<void> {
  if (!Number.isInteger(config.trialCount) || config.trialCount < 1) {
    throw new Error('BENCHMARK_TRIALS must be a positive integer');
  }
  if (!Number.isInteger(config.warmupTrials) || config.warmupTrials < 0) {
    throw new Error('BENCHMARK_WARMUP must be a non-negative integer');
  }
  const quality = collectQualityCases();
  const server = await startBenchmarkServer();
  try {
    const measurements = await runMeasurements(server.url, config);
    const report = writeReport({ config, measurements, ...quality });
    rmSync(resolve(process.cwd(), 'reports', 'benchmark-error.json'), { force: true });
    console.log(JSON.stringify({ report, measurements }, null, 2));
  } finally {
    await server.stop();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    const reportPath = resolve(process.cwd(), 'reports', 'benchmark-error.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify({ error: String(error), stack: error?.stack }, null, 2) + '\n', 'utf8');
    console.error(error);
    process.exit(1);
  });
