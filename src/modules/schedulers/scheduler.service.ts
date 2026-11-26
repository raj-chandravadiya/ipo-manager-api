import { getTaskHandler, type TaskContext } from '../../handlers/index.js';
import { Scheduler } from './scheduler.model.js';
import { SchedulerLog } from './scheduler-log.model.js';

export class SchedulerService {
  /**
   * Executes a scheduler job by ID.
   * - Checks if job is active
   * - Prevents overlapping runs using distributed lock (is_running)
   * - Executes the matching handler from src/handlers
   * - Automatically retries up to max_retries on failure
   * - Audits execution in scheduler_logs
   */
  async executeJob(
    schedulerId: number,
    triggerType: 'CRON' | 'MANUAL' = 'CRON',
  ): Promise<SchedulerLog | null> {
    const scheduler = await Scheduler.findByPk(schedulerId);
    if (!scheduler) {
      console.warn(`[Scheduler] Job #${schedulerId} not found.`);
      return null;
    }

    if (!scheduler.isActive) {
      console.log(`[Scheduler:${scheduler.name}] Skipped: job is inactive.`);
      return SchedulerLog.create({
        schedulerId: scheduler.id,
        status: 'SKIPPED',
        triggerType,
        startedAt: new Date(),
        finishedAt: new Date(),
        durationMs: 0,
        errorMessage: 'Job is marked as inactive.',
      });
    }

    // Atomic concurrency lock: prevent overlapping runs
    const [locked] = await Scheduler.update(
      { isRunning: true },
      { where: { id: scheduler.id, isRunning: false } },
    );

    if (locked === 0) {
      console.log(`[Scheduler:${scheduler.name}] Skipped: job is already running.`);
      return SchedulerLog.create({
        schedulerId: scheduler.id,
        status: 'SKIPPED',
        triggerType,
        startedAt: new Date(),
        finishedAt: new Date(),
        durationMs: 0,
        errorMessage: 'Execution skipped: previous instance is still running.',
      });
    }

    const handler = getTaskHandler(scheduler.taskHandler);
    if (!handler) {
      await Scheduler.update({ isRunning: false }, { where: { id: scheduler.id } });
      return SchedulerLog.create({
        schedulerId: scheduler.id,
        status: 'FAILED',
        triggerType,
        startedAt: new Date(),
        finishedAt: new Date(),
        durationMs: 0,
        errorMessage: `Handler '${scheduler.taskHandler}' is not registered in src/handlers.`,
      });
    }

    const startedAt = new Date();
    const startTimeMs = Date.now();
    const maxAttempts = 1 + (scheduler.maxRetries || 0);
    let attempt = 1;
    let finalError: Error | null = null;
    let output: Record<string, unknown> | null = null;

    const log = await SchedulerLog.create({
      schedulerId: scheduler.id,
      status: 'RUNNING',
      triggerType,
      startedAt,
      attemptNumber: attempt,
    });

    while (attempt <= maxAttempts) {
      try {
        const context: TaskContext = {
          schedulerId: scheduler.id,
          schedulerName: scheduler.name,
          payload: scheduler.payload || null,
          attempt,
          log: (msg: string, ...args: unknown[]) => {
            console.log(`[Scheduler:${scheduler.name}] ${msg}`, ...args);
          },
        };

        const result = await handler(context);
        output = (result as Record<string, unknown>) || { success: true };
        finalError = null;
        break;
      } catch (err) {
        finalError = err instanceof Error ? err : new Error(String(err));
        console.error(
          `[Scheduler:${scheduler.name}] Attempt ${attempt}/${maxAttempts} failed:`,
          finalError.message,
        );
        attempt++;
      }
    }

    const finishedAt = new Date();
    const durationMs = Date.now() - startTimeMs;
    const isSuccess = finalError === null;

    await log.update({
      status: isSuccess ? 'SUCCESS' : 'FAILED',
      finishedAt,
      durationMs,
      attemptNumber: isSuccess ? attempt : attempt - 1,
      outputSummary: output,
      errorMessage: finalError?.message || null,
      errorStack: finalError?.stack || null,
    });

    // Release lock & update lastRunAt
    await Scheduler.update(
      { isRunning: false, lastRunAt: finishedAt },
      { where: { id: scheduler.id } },
    );

    return log;
  }

  /**
   * Helper to execute a scheduler by its unique name
   */
  async executeByName(
    name: string,
    triggerType: 'CRON' | 'MANUAL' = 'MANUAL',
  ): Promise<SchedulerLog | null> {
    const scheduler = await Scheduler.findOne({ where: { name } });
    if (!scheduler) {
      console.warn(`[Scheduler] Job '${name}' not found.`);
      return null;
    }
    return this.executeJob(scheduler.id, triggerType);
  }

  /**
   * Helper to trigger all active schedulers
   */
  async executeAllActive(): Promise<void> {
    const activeSchedulers = await Scheduler.findAll({
      where: { isActive: true, isRunning: false },
    });

    for (const job of activeSchedulers) {
      await this.executeJob(job.id, 'CRON');
    }
  }
}

export const schedulerService = new SchedulerService();
