import { app } from "./app.js";
import { connectDatabase, sequelize } from "./config/database.js";
import { env } from "./config/env.js";
import { UserOtp } from "./modules/auth/user-otp.model.js";
import { schedulerRunner } from "./modules/schedulers/index.js";

async function bootstrap(): Promise<void> {
	try {
		console.log(`Starting IPO Management System in [${env.nodeEnv}] mode...`);

		await connectDatabase();
		await UserOtp.sync();

		// Start background automated cron schedulers from database
		await schedulerRunner.start();

		const server = app.listen(env.port, env.host, () => {
			console.log(
				`✓ Server is actively listening on http://${env.host}:${env.port}`,
			);
		});

		const gracefulShutdown = async (signal: string) => {
			console.log(`\nReceived ${signal}. Shutting down gracefully...`);
			schedulerRunner.stop();

			server.close(async () => {
				console.log("HTTP server closed.");
				try {
					await sequelize.close();
					console.log("Database connection pool closed.");
					process.exit(0);
				} catch (err) {
					console.error("Error during database shutdown:", err);
					process.exit(1);
				}
			});

			setTimeout(() => {
				console.error("Forcefully shutting down after timeout.");
				process.exit(1);
			}, 10000);
		};

		process.on("SIGINT", () => gracefulShutdown("SIGINT"));
		process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
	} catch (error) {
		console.error("Fatal initialization error:", error);
		process.exit(1);
	}
}

bootstrap();
