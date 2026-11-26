import pg from "pg";
import { Sequelize, type Options } from "sequelize";
import { env } from "./env.js";

// Automatically parse PostgreSQL BIGINT (int8 / type 20) as JavaScript number
pg.types.setTypeParser(20, (val: string) => Number.parseInt(val, 10));

const commonOptions: Options = {
	dialect: "postgres",
	logging: env.database.logging ? console.log : false,
	pool: {
		max: env.database.poolMax,
		min: env.database.poolMin,
		acquire: 30000,
		idle: 10000,
	},
	dialectOptions: env.database.ssl
		? {
				ssl: {
					require: true,
					rejectUnauthorized: false,
				},
			}
		: {},
	define: {
		underscored: true,
		timestamps: true,
		createdAt: "created_at",
		updatedAt: "updated_at",
	},
};

export const sequelize = env.database.url
	? new Sequelize(env.database.url, commonOptions)
	: new Sequelize(env.database.name, env.database.user, env.database.password, {
			...commonOptions,
			host: env.database.host,
			port: env.database.port,
		});

export async function connectDatabase(): Promise<void> {
	try {
		await sequelize.authenticate();
		console.log(
			"✓ PostgreSQL Database connection has been established successfully.",
		);
	} catch (error) {
		console.error("✗ Unable to connect to PostgreSQL database:", error);
		throw error;
	}
}
