import type { Request, Response } from "express";
import { sequelize } from "../../config/database.js";
import { env } from "../../config/env.js";

export class HealthController {
	/**
	 * Comprehensive health check returning service status, DB connectivity, uptime and memory.
	 */
	async getHealth(_req: Request, res: Response): Promise<Response> {
		const startTime = Date.now();
		let dbStatus = "UP";
		let dbResponseTimeMs = 0;
		let dbError: string | undefined;

		try {
			const dbStart = Date.now();
			await sequelize.authenticate();
			dbResponseTimeMs = Date.now() - dbStart;
		} catch (err) {
			dbStatus = "DOWN";
			dbResponseTimeMs = Date.now() - startTime;
			dbError = err instanceof Error ? err.message : String(err);
		}

		const isHealthy = dbStatus === "UP";
		const statusCode = isHealthy ? 200 : 503;
		const mem = process.memoryUsage();

		return res.status(statusCode).json({
			success: isHealthy,
			status: isHealthy ? "UP" : "DOWN",
			timestamp: new Date().toISOString(),
			uptime: Math.floor(process.uptime()),
			environment: env.nodeEnv,
			services: {
				database: {
					status: dbStatus,
					responseTimeMs: dbResponseTimeMs,
					...(dbError ? { error: dbError } : {}),
				},
			},
			system: {
				memory: {
					rssMb: Math.round((mem.rss / 1024 / 1024) * 100) / 100,
					heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 100) / 100,
					heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 100) / 100,
				},
			},
		});
	}

	/**
	 * Lightweight liveness probe for load balancers / orchestrators.
	 */
	getLiveness(_req: Request, res: Response): Response {
		return res.status(200).json({
			status: "UP",
			timestamp: new Date().toISOString(),
		});
	}

	/**
	 * Readiness probe verifying downstream dependencies (database).
	 */
	async getReadiness(_req: Request, res: Response): Promise<Response> {
		try {
			await sequelize.authenticate();
			return res.status(200).json({
				status: "READY",
				timestamp: new Date().toISOString(),
			});
		} catch (err) {
			return res.status(503).json({
				status: "NOT_READY",
				error: err instanceof Error ? err.message : String(err),
				timestamp: new Date().toISOString(),
			});
		}
	}
}

export const healthController = new HealthController();
