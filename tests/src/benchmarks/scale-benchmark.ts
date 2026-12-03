import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startBenchmarkServer } from './runtime';
import { writeScaleReport } from './scale-report';
import { runScaleTrial, ScaleConfig, ScaleTrialRun } from './scale-workload';

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

function readConfig(): ScaleConfig {
  const clientCounts = (process.env.BENCHMARK_SCALE_CLIENTS ?? '10,50,100')
    .split(',').map((item) => Number(item.trim()));
  if (clientCounts.length === 0 || clientCounts.some((count) => !Number.isSafeInteger(count) || count < 2)
    || new Set(clientCounts).size !== clientCounts.length) {
    throw new Error('BENCHMARK_SCALE_CLIENTS must contain distinct integers of at least 2');
  }
  const config: ScaleConfig = {
    clientCounts,
    trials: positiveInteger('BENCHMARK_SCALE_TRIALS', 3),
    durationMs: positiveInteger('BENCHMARK_SCALE_DURATION_MS', 5000),
    targetOpsPerSecond: positiveInteger('BENCHMARK_SCALE_RATE', 100),
  };
  if (Math.floor(config.durationMs * config.targetOpsPerSecond / 1000) < Math.max(...clientCounts)) {
    throw new Error('The measured window must schedule at least one edit per client');
  }
  return config;
}

async function main(): Promise<void> {
  const config = readConfig();
  const server = await startBenchmarkServer();
  try {
    const runs: ScaleTrialRun[] = [];
    for (const clients of config.clientCounts) {
      for (let trial = 1; trial <= config.trials; trial += 1) {
        console.log(`[scale] ${clients} clients, trial ${trial}/${config.trials}`);
        runs.push(await runScaleTrial(server.url, clients, trial, config));
      }
    }
    const reportPath = writeScaleReport(config, runs);
    rmSync(resolve(process.cwd(), 'reports', 'scale-error.json'), { force: true });
    console.log(`[scale] report: ${reportPath}`);
  } finally {
    await server.stop();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    const directory = resolve(process.cwd(), 'reports');
    mkdirSync(directory, { recursive: true });
    writeFileSync(resolve(directory, 'scale-error.json'), `${JSON.stringify({ error: String(error), stack: error?.stack }, null, 2)}\n`, 'utf8');
    console.error(error);
    process.exit(1);
  });
