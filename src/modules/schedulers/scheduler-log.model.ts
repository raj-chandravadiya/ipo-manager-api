import {
  type CreationOptional,
  DataTypes,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  Model,
  type NonAttribute,
} from 'sequelize';
import { sequelize } from '../../config/database.js';
import type { Scheduler } from './scheduler.model.js';

export class SchedulerLog extends Model<
  InferAttributes<SchedulerLog, { omit: 'scheduler' }>,
  InferCreationAttributes<SchedulerLog, { omit: 'scheduler' }>
> {
  declare id: CreationOptional<number>;
  declare schedulerId: ForeignKey<number>;
  declare status: 'RUNNING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
  declare triggerType: CreationOptional<'CRON' | 'MANUAL'>;
  declare startedAt: Date;
  declare finishedAt: CreationOptional<Date | null>;
  declare durationMs: CreationOptional<number | null>;
  declare attemptNumber: CreationOptional<number>;
  declare outputSummary: CreationOptional<Record<string, unknown> | null>;
  declare errorMessage: CreationOptional<string | null>;
  declare errorStack: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare scheduler?: NonAttribute<Scheduler>;
}

SchedulerLog.init(
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      autoIncrementIdentity: true,
      primaryKey: true,
    },
    schedulerId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'scheduler_id',
      references: {
        model: 'schedulers',
        key: 'id',
      },
      onDelete: 'CASCADE',
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    triggerType: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'CRON',
      field: 'trigger_type',
    },
    startedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: 'started_at',
    },
    finishedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'finished_at',
    },
    durationMs: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'duration_ms',
    },
    attemptNumber: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      field: 'attempt_number',
    },
    outputSummary: {
      type: DataTypes.JSONB,
      allowNull: true,
      field: 'output_summary',
    },
    errorMessage: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'error_message',
    },
    errorStack: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'error_stack',
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
      field: 'created_at',
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
      field: 'updated_at',
    },
  },
  {
    sequelize,
    tableName: 'scheduler_logs',
    timestamps: true,
    underscored: true,
  },
);
