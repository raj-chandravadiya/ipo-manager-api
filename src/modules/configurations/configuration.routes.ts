import { Router } from 'express';
import { configurationController } from './configuration.controller.js';

export const configurationRoutes = Router();

configurationRoutes.get('/', (req, res, next) => {
  configurationController.getAll(req, res, next);
});

configurationRoutes.get('/registrars', (req, res, next) => {
  configurationController.getRegistrarPortals(req, res, next);
});

configurationRoutes.get('/:referenceCode', (req, res, next) => {
  configurationController.getByReferenceCode(req, res, next);
});

