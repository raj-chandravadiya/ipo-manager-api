import {
  type CreationOptional,
  DataTypes,
  type InferAttributes,
  type InferCreationAttributes,
  Model,
  type NonAttribute,
} from 'sequelize';
import { sequelize } from '../../config/database.js';
import type { SchedulerLog } from './scheduler-log.model.js';

export class Scheduler extends Model<
  InferAttributes<Scheduler, { omit: 'logs' }>,
  InferCreationAttributes<Scheduler, { omit: 'logs' }>
> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare description: CreationOptional<string | null>;
  declare taskHandler: string;
  declare cronExpression: string;
  declare timezone: CreationOptional<string>;
  declare payload: CreationOptional<Record<string, unknown> | null>;
  declare isActive: CreationOptional<boolean>;
  declare isRunning: CreationOptional<boolean>;
  declare maxRetries: CreationOptional<number>;
  declare lastRunAt: CreationOptional<Date | null>;
  declare nextRunAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare logs?: NonAttribute<SchedulerLog[]>;
}

Scheduler.init(
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      autoIncrementIdentity: true,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: true,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    taskHandler: {
      type: DataTypes.STRING(150),
      allowNull: false,
      field: 'task_handler',
    },
    cronExpression: {
      type: DataTypes.STRING(50),
      allowNull: false,
      field: 'cron_expression',
    },
    timezone: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: 'Asia/Kolkata',
    },
    payload: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'is_active',
    },
    isRunning: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'is_running',
    },
    maxRetries: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'max_retries',
    },
    lastRunAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'last_run_at',
    },
    nextRunAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'next_run_at',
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
    tableName: 'schedulers',
    timestamps: true,
    underscored: true,
  },
);
