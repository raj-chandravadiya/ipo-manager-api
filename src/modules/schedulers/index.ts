import { Scheduler } from './scheduler.model.js';
import { SchedulerLog } from './scheduler-log.model.js';

// Setup Sequelize associations
Scheduler.hasMany(SchedulerLog, { foreignKey: 'schedulerId', as: 'logs' });
SchedulerLog.belongsTo(Scheduler, { foreignKey: 'schedulerId', as: 'scheduler' });

export { Scheduler, SchedulerLog };
export * from './scheduler.service.js';
export * from './scheduler.runner.js';
