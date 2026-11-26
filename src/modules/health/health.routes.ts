import { Router } from "express";
import { healthController } from "./health.controller.js";

const router = Router();

// Primary health check endpoint
router.get("/", (req, res) => healthController.getHealth(req, res));

// Liveness and readiness endpoints for k8s / containers / monitoring probes
router.get("/live", (req, res) => healthController.getLiveness(req, res));
router.get("/ready", (req, res) => healthController.getReadiness(req, res));

export const healthRoutes = router;
