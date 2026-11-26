import cron, { type ScheduledTask } from 'node-cron';
import { Scheduler } from './scheduler.model.js';
import { schedulerService } from './scheduler.service.js';

/**
 * Background Cron Runner using node-cron.
 * Automatically loads active schedulers from the database and runs them on their cron schedule.
 */
export class SchedulerRunner {
  private tasks = new Map<number, ScheduledTask>();

  /**
   * Starts all active cron jobs from the schedulers table.
   */
  async start(): Promise<void> {
    console.log('[SchedulerRunner] Initializing active cron jobs from database...');
    await this.reload();
  }

  /**
   * Stops existing tasks and re-schedules all active jobs from the database.
   */
  async reload(): Promise<void> {
    this.stop();

    try {
      const activeSchedulers = await Scheduler.findAll({
        where: { isActive: true },
      });

      for (const job of activeSchedulers) {
        this.schedule(job);
      }

      console.log(`[SchedulerRunner] ✓ Active cron tasks scheduled: ${this.tasks.size}`);
    } catch (err) {
      console.error('[SchedulerRunner] Failed to load active schedulers from database:', err);
    }
  }

  /**
   * Registers a single scheduler job with node-cron.
   */
  private schedule(job: Scheduler): void {
    if (!cron.validate(job.cronExpression)) {
      console.warn(
        `[SchedulerRunner] Invalid cron expression '${job.cronExpression}' for job '${job.name}'. Skipping.`,
      );
      return;
    }

    const timezone = job.timezone || 'Asia/Kolkata';

    const task = cron.schedule(
      job.cronExpression,
      async () => {
        console.log(`[SchedulerRunner] Cron triggered for job: '${job.name}' (ID: ${job.id})`);
        try {
          await schedulerService.executeJob(job.id, 'CRON');
        } catch (err) {
          console.error(`[SchedulerRunner] Error running scheduled job '${job.name}':`, err);
        }
      },
      {
        timezone,
      },
    );

    // Handle missed executions (e.g. if terminal was paused by mouse click or system was asleep)
    (task as unknown as { on?: (event: string, fn: (ctx: unknown) => void) => void }).on?.(
      'execution:missed',
      () => {
        console.warn(
          `[SchedulerRunner] Notice: Execution for '${job.name}' was delayed/missed (terminal paused or system sleep). Triggering catch-up run now...`,
        );
        schedulerService.executeJob(job.id, 'CRON').catch((err) => {
          console.error(`[SchedulerRunner] Error running catch-up for '${job.name}':`, err);
        });
      },
    );

    // Calculate next execution time for display
    let nextRunInfo = '';
    try {
      const nextRun = (task as unknown as { getNextRun?: () => Date }).getNextRun?.();
      if (nextRun) {
        const timeStr = new Date(nextRun).toLocaleTimeString('en-IN', { timeZone: timezone });
        nextRunInfo = ` | Next run at: ${timeStr} (${timezone})`;
      }
    } catch {
      // ignore
    }

    this.tasks.set(job.id, task);
    console.log(
      `[SchedulerRunner] • Registered job '${job.name}' [${job.cronExpression}]${nextRunInfo}`,
    );
  }

  /**
   * Trigger any scheduler immediately by name
   */
  async triggerNow(name: string): Promise<void> {
    await schedulerService.executeByName(name, 'MANUAL');
  }

  /**
   * Gracefully stops all scheduled cron tasks.
   */
  stop(): void {
    for (const task of this.tasks.values()) {
      task.stop();
    }
    this.tasks.clear();
  }
}

export const schedulerRunner = new SchedulerRunner();
