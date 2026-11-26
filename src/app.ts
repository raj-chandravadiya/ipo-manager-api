import cors from "cors";
import express, { type Application } from "express";
import helmet from "helmet";
import { errorHandler } from "./common/middlewares/error-handler.js";
import { notFoundHandler } from "./common/middlewares/not-found-handler.js";
import { env } from "./config/env.js";
import { allotmentRoutes } from "./modules/allotment/allotment.routes.js";
import { applicationRoutes } from "./modules/applications/application.routes.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { dashboardRoutes } from "./modules/dashboard/dashboard.routes.js";
import { dematAccountRoutes } from "./modules/demat-accounts/demat-account.routes.js";
import { fundingSourceRoutes } from "./modules/funding-sources/funding-source.routes.js";
import { adminIpoRoutes, ipoRoutes } from "./modules/ipos/ipo.routes.js";
import { lookupRoutes } from "./modules/lookups/lookup.routes.js";
import { configurationRoutes } from "./modules/configurations/configuration.routes.js";
import { healthRoutes } from "./modules/health/health.routes.js";

export const app: Application = express();

app.use(helmet());
app.use(
	cors({
		origin: (origin, callback) => {
			if (!origin || env.cors.origin === "*" || !env.isProduction) {
				return callback(null, true);
			}
			const allowedOrigins = env.cors.origin
				.split(",")
				.map((o) => o.trim())
				.filter(Boolean);
			if (allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
				return callback(null, true);
			}
			return callback(null, false);
		},
		credentials: true,
	}),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

// Module Routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/lookups", lookupRoutes);
app.use("/api/v1/ipos", ipoRoutes);
app.use("/api/v1/admin/ipos", adminIpoRoutes);
app.use("/api/v1/demat-accounts", dematAccountRoutes);
app.use("/api/v1/funding-sources", fundingSourceRoutes);
app.use("/api/v1/applications", applicationRoutes);
app.use("/api/v1/allotment", allotmentRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/configurations", configurationRoutes);

// Health check endpoints (available at both /health and /api/v1/health)
app.use("/health", healthRoutes);
app.use("/api/v1/health", healthRoutes);

// Fallback handlers
app.use(notFoundHandler);
app.use(errorHandler);
