import * as fs from 'fs';
import * as path from 'path';
import dotenv from 'dotenv';

// Load environment variables before importing DB/env modules (supports repo root or api cwd)
const rootEnv = path.resolve(process.cwd(), '.env');
const apiEnv = path.resolve(process.cwd(), 'api/.env');
if (fs.existsSync(rootEnv)) {
  dotenv.config({ path: rootEnv });
} else if (fs.existsSync(apiEnv)) {
  dotenv.config({ path: apiEnv });
} else {
  dotenv.config();
}

import { Op } from 'sequelize';
import { connectDatabase, sequelize } from '../config/database.js';
import { getTaskHandler, taskHandlers, type TaskContext } from '../handlers/index.js';
import { SchedulerLog } from '../modules/schedulers/scheduler-log.model.js';
import { Scheduler } from '../modules/schedulers/scheduler.model.js';

interface CliOptions {
  targets: string[];
  list: boolean;
  force: boolean;
  respectActive: boolean;
  payload: Record<string, unknown>;
}

function printUsage(): void {
  console.log(`
Manual Scheduler Runner (runs one or more schedulers once without affecting automatic cron jobs)

Usage:
  npm run scheduler:run -- <scheduler_name_or_handler> [more_names...] [options]
  npm run scheduler:run -- --list

Options:
  --list                List all schedulers from DB and registered handler names
  --force               Pass { force: true } in context.payload (overrides disabled/version checks)
  --active-only         Skip schedulers marked is_active = false in DB
  --payload='<json>'    Merge custom JSON payload (e.g. --payload='{"ipoId":12}')
  --help, -h            Show this help message
`);
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    targets: [],
    list: false,
    force: false,
    respectActive: false,
    payload: {},
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (arg === '--list' || arg === '-l') {
      options.list = true;
    } else if (arg === '--force' || arg === '-f') {
      options.force = true;
    } else if (arg === '--active-only') {
      options.respectActive = true;
    } else if (arg.startsWith('--payload=')) {
      const rawJson = arg.slice('--payload='.length);
      options.payload = parsePayloadJson(rawJson);
    } else if (arg === '--payload') {
      const next = argv[i + 1];
      if (!next) {
        throw new Error('--payload requires a JSON string value');
      }
      i++;
      options.payload = parsePayloadJson(next);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      options.targets.push(arg);
    }
  }

  return options;
}

function parsePayloadJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Payload must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid --payload JSON: ${msg}`);
  }
}

async function listSchedulers(): Promise<void> {
  const rows = await Scheduler.findAll({ order: [['id', 'ASC']] });
  console.log('\nDatabase Schedulers:');
  if (rows.length === 0) {
    console.log('  (none found in schedulers table)');
  } else {
    console.table(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        taskHandler: r.taskHandler,
        isActive: r.isActive,
        isRunning: r.isRunning,
        cron: r.cronExpression,
      })),
    );
  }

  console.log('Registered Handler Keys:', Object.keys(taskHandlers).join(', '));
}

async function executeSingleScheduler(
  target: string,
  options: CliOptions,
): Promise<boolean> {
  const scheduler = await Scheduler.findOne({
    where: {
      [Op.or]: [{ name: target }, { taskHandler: target }],
    },
  });

  if (!scheduler) {
    const directHandler = getTaskHandler(target);
    if (!directHandler) {
      console.error(
        `[ManualScheduler] ✗ Unknown scheduler or handler '${target}'. Run with --list to see valid names.`,
      );
      return false;
    }

    console.log(
      `[ManualScheduler] Running registered handler '${target}' directly (no matching DB scheduler row)...`,
    );
    const mergedPayload = {
      ...options.payload,
      ...(options.force ? { force: true } : {}),
    };
    const context: TaskContext = {
      schedulerId: 0,
      schedulerName: target,
      payload: Object.keys(mergedPayload).length > 0 ? mergedPayload : null,
      attempt: 1,
      log: (msg: string, ...args: unknown[]) => {
        console.log(`[Manual:${target}] ${msg}`, ...args);
      },
    };
    const result = await directHandler(context);
    console.log(`[ManualScheduler] ✓ Completed '${target}':`, JSON.stringify(result, null, 2));
    return true;
  }

  if (options.respectActive && !scheduler.isActive) {
    console.log(
      `[ManualScheduler] - Skipped '${scheduler.name}': is_active = false and --active-only was set.`,
    );
    return true;
  }

  const handler = getTaskHandler(scheduler.taskHandler);
  if (!handler) {
    console.error(
      `[ManualScheduler] ✗ Handler '${scheduler.taskHandler}' for scheduler '${scheduler.name}' is not registered.`,
    );
    return false;
  }

  // Acquire atomic DB lock only if no automatic CRON or other manual run currently holds it.
  // Never alter `is_active` or reload `SchedulerRunner` so automatic cron scheduling stays untouched.
  const [locked] = await Scheduler.update(
    { isRunning: true },
    { where: { id: scheduler.id, isRunning: false } },
  );

  if (locked === 0) {
    console.warn(
      `[ManualScheduler] ! Skipped '${scheduler.name}': already running (likely an automatic cron execution). Leaving lock untouched.`,
    );
    await SchedulerLog.create({
      schedulerId: scheduler.id,
      status: 'SKIPPED',
      triggerType: 'MANUAL',
      startedAt: new Date(),
      finishedAt: new Date(),
      durationMs: 0,
      errorMessage: 'Manual CLI execution skipped: another instance is already running.',
    });
    return true;
  }

  const startedAt = new Date();
  const startTimeMs = Date.now();
  const logEntry = await SchedulerLog.create({
    schedulerId: scheduler.id,
    status: 'RUNNING',
    triggerType: 'MANUAL',
    startedAt,
    attemptNumber: 1,
  });

  let finalError: Error | null = null;
  let output: Record<string, unknown> | null = null;

  try {
    const mergedPayload = {
      ...(scheduler.payload || {}),
      ...options.payload,
      ...(options.force ? { force: true } : {}),
    };

    console.log(
      `\n[ManualScheduler] ▶ Executing '${scheduler.name}' (handler: ${scheduler.taskHandler}, dbActive: ${scheduler.isActive})...`,
    );

    const context: TaskContext = {
      schedulerId: scheduler.id,
      schedulerName: scheduler.name,
      payload: Object.keys(mergedPayload).length > 0 ? mergedPayload : null,
      attempt: 1,
      log: (msg: string, ...args: unknown[]) => {
        console.log(`[Manual:${scheduler.name}] ${msg}`, ...args);
      },
    };

    const result = await handler(context);
    output = (result as Record<string, unknown>) || { success: true };
  } catch (err) {
    finalError = err instanceof Error ? err : new Error(String(err));
    console.error(`[ManualScheduler] ✗ Failed '${scheduler.name}':`, finalError.message);
  } finally {
    const finishedAt = new Date();
    const durationMs = Date.now() - startTimeMs;
    const isSuccess = finalError === null;

    await logEntry.update({
      status: isSuccess ? 'SUCCESS' : 'FAILED',
      finishedAt,
      durationMs,
      outputSummary: output,
      errorMessage: finalError?.message || null,
      errorStack: finalError?.stack || null,
    });

    // Release only the lock we acquired without modifying is_active or cron config
    await Scheduler.update(
      { isRunning: false, lastRunAt: finishedAt },
      { where: { id: scheduler.id } },
    );

    if (isSuccess) {
      console.log(
        `[ManualScheduler] ✓ Completed '${scheduler.name}' in ${durationMs}ms:`,
        JSON.stringify(output, null, 2),
      );
    }
  }

  return finalError === null;
}

async function run(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (!options.list && options.targets.length === 0) {
    printUsage();
    await connectDatabase();
    await listSchedulers();
    return;
  }

  await connectDatabase();

  if (options.list) {
    await listSchedulers();
    if (options.targets.length === 0) {
      return;
    }
  }

  let hasFailures = false;
  for (const target of options.targets) {
    const ok = await executeSingleScheduler(target, options);
    if (!ok) {
      hasFailures = true;
    }
  }

  if (hasFailures) {
    process.exitCode = 1;
  }
}

run()
  .catch((err) => {
    console.error('[ManualScheduler] Fatal error:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await sequelize.close();
    } catch {
      // ignore close errors on exit
    }
  });
