import pg from 'pg';
import { Sequelize } from 'sequelize';
import { env } from './env.js';

// Automatically parse PostgreSQL BIGINT (int8 / type 20) as JavaScript number
pg.types.setTypeParser(20, (val: string) => Number.parseInt(val, 10));

export const sequelize = new Sequelize(
  env.database.name,
  env.database.user,
  env.database.password,
  {
    host: env.database.host,
    port: env.database.port,
    dialect: 'postgres',
    logging: env.database.logging ? console.log : false,
    pool: {
      max: 20,
      min: 2,
      acquire: 30000,
      idle: 10000,
    },
    define: {
      underscored: true,
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
);

export async function connectDatabase(): Promise<void> {
  try {
    await sequelize.authenticate();
    console.log('✓ PostgreSQL Database connection has been established successfully.');
  } catch (error) {
    console.error('✗ Unable to connect to PostgreSQL database:', error);
    throw error;
  }
}
