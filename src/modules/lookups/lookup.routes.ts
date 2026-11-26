import { Router } from 'express';
import { lookupController } from './lookup.controller.js';
import { lookupParamsValidator } from './lookup.validator.js';

const router = Router();

router.get('/', (req, res, next) => {
  lookupController.getAllLookups(req, res, next);
});

router.get('/:code', lookupParamsValidator, (req, res, next) => {
  lookupController.getLookupByCode(req, res, next);
});

router.get('/:code/details', lookupParamsValidator, (req, res, next) => {
  lookupController.getLookupDetailsByCategory(req, res, next);
});

export const lookupRoutes = router;
