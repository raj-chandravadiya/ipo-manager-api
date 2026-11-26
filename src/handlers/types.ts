export interface TaskContext {
  schedulerId: number;
  schedulerName: string;
  payload?: Record<string, unknown> | null;
  attempt: number;
  log: (message: string, ...args: unknown[]) => void;
}

export type TaskHandler = (context: TaskContext) => Promise<Record<string, unknown> | void>;
