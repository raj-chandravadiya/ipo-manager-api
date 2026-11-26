import { Joi, Segments, celebrate } from 'celebrate';

const VALID_APPLICATION_TYPES = ['NORMAL', 'THIRD_PARTY'];
const VALID_CATEGORIES = ['RETAIL', 'SHNI', 'BHNI', 'SHAREHOLDER'];
const VALID_STATUSES = ['PENDING', 'ALLOTMENT', 'LISTED', 'SETTLED', 'CLOSED', 'ALLOTTED', 'PARTIALLY_ALLOTTED', 'NOT_ALLOTTED'];
const VALID_ALLOTMENT_STATUSES = ['ALLOTMENT', 'ALLOTTED', 'PARTIALLY_ALLOTTED', 'NOT_ALLOTTED'];
const VALID_SETTLEMENT_STATUSES = ['NOT_REQUIRED', 'PENDING', 'SETTLED'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const createApplicationValidator = celebrate({
  [Segments.BODY]: Joi.object({
    ipoId: Joi.number().integer().positive().required().messages({
      'number.base': 'IPO ID must be a valid integer ID',
      'any.required': 'IPO ID is required',
    }),
    dematAccountId: Joi.number().integer().positive().required().messages({
      'number.base': 'Demat Account ID must be a valid integer ID',
      'any.required': 'Demat Account ID is required',
    }),
    fundingSourceId: Joi.number().integer().positive().required().messages({
      'number.base': 'Funding Source ID must be a valid integer ID',
      'any.required': 'Funding Source ID is required',
    }),
    applicationTypeCode: Joi.string()
      .valid(...VALID_APPLICATION_TYPES)
      .required()
      .messages({
        'any.only': `Application type must be one of: ${VALID_APPLICATION_TYPES.join(', ')}`,
        'any.required': 'Application type is required',
      }),
    categoryCode: Joi.string()
      .valid(...VALID_CATEGORIES)
      .required()
      .messages({
        'any.only': `Category must be one of: ${VALID_CATEGORIES.join(', ')}`,
        'any.required': 'Category is required',
      }),
    lotsApplied: Joi.number().integer().min(1).default(1).messages({
      'number.min': 'Lots applied must be at least 1',
    }),
    actualFundedAmount: Joi.number().positive().precision(2).optional(),
    commissionRate: Joi.number().min(0).max(100).precision(2).default(0.0).messages({
      'number.min': 'Commission rate cannot be negative',
      'number.max': 'Commission rate cannot exceed 100%',
    }),
    panNumber: Joi.string().trim().max(10).uppercase().optional().allow('', null),
    identifierType: Joi.string().trim().max(20).optional().allow('', null),
    identifierValue: Joi.string().trim().max(50).optional().allow('', null),
  }),
});

export const bulkCreateApplicationValidator = celebrate({
  [Segments.BODY]: Joi.object({
    ipoId: Joi.number().integer().positive().required().messages({
      'number.base': 'IPO ID must be a valid integer ID',
      'any.required': 'IPO ID is required',
    }),
    fundingSourceId: Joi.number().integer().positive().optional().allow(null).messages({
      'number.base': 'Funding Source ID must be a valid integer ID',
    }),
    applicationTypeCode: Joi.string()
      .valid(...VALID_APPLICATION_TYPES)
      .default('THIRD_PARTY'),
    defaultCategoryCode: Joi.string()
      .valid(...VALID_CATEGORIES)
      .default('RETAIL'),
    defaultLotsApplied: Joi.number().integer().min(1).default(1),
    defaultCommissionRate: Joi.number().min(0).max(100).precision(2).default(0.0),
    applications: Joi.array()
      .items(
        Joi.object({
          dematAccountId: Joi.number().integer().positive().required().messages({
            'number.base': 'Demat Account ID must be a valid integer ID',
            'any.required': 'Demat Account ID is required for each application in the batch',
          }),
          fundingSourceId: Joi.number().integer().positive().optional(),
          lotsApplied: Joi.number().integer().min(1).optional(),
          categoryCode: Joi.string()
            .valid(...VALID_CATEGORIES)
            .optional(),
          commissionRate: Joi.number().min(0).max(100).precision(2).optional(),
          panNumber: Joi.string().trim().max(10).uppercase().optional().allow('', null),
          identifierType: Joi.string().trim().max(20).optional().allow('', null),
          identifierValue: Joi.string().trim().max(50).optional().allow('', null),
        }),
      )
      .min(1)
      .required()
      .messages({
        'array.min': 'At least one application item must be provided in the batch',
        'any.required': 'Applications batch array is required',
      }),
  }),
});

export const updateApplicationValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Application ID must be a valid integer ID',
    }),
  }),
  [Segments.BODY]: Joi.object({
    lotsApplied: Joi.number().integer().min(1).optional(),
    categoryCode: Joi.string()
      .valid(...VALID_CATEGORIES)
      .optional(),
    commissionRate: Joi.number().min(0).max(100).precision(2).optional(),
    fundingSourceId: Joi.number().integer().positive().optional(),
    identifierType: Joi.string().trim().max(20).optional().allow('', null),
    identifierValue: Joi.string().trim().max(50).optional().allow('', null),
  }),
});

export const recordAllotmentValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Application ID must be a valid integer ID',
    }),
  }),
  [Segments.BODY]: Joi.object({
    statusCode: Joi.string()
      .valid(...VALID_ALLOTMENT_STATUSES)
      .required()
      .messages({
        'any.only': `Allotment status must be one of: ${VALID_ALLOTMENT_STATUSES.join(', ')}`,
        'any.required': 'Allotment status is required',
      }),
    sharesAllotted: Joi.number().integer().min(1).optional(),
  }),
});

export const batchAllotmentValidator = celebrate({
  [Segments.BODY]: Joi.object({
    ipoId: Joi.number().integer().positive().required().messages({
      'number.base': 'IPO ID must be a valid integer ID',
      'any.required': 'IPO ID is required',
    }),
    items: Joi.array()
      .items(
        Joi.object({
          applicationId: Joi.number().integer().positive().required().messages({
            'number.base': 'Application ID must be a valid integer ID',
            'any.required': 'Application ID is required for each batch item',
          }),
          statusCode: Joi.string()
            .valid(...VALID_ALLOTMENT_STATUSES)
            .required()
            .messages({
              'any.only': `Allotment status must be one of: ${VALID_ALLOTMENT_STATUSES.join(', ')}`,
              'any.required': 'Allotment status is required',
            }),
          sharesAllotted: Joi.number().integer().min(1).optional(),
        }),
      )
      .min(1)
      .required()
      .messages({
        'array.min': 'At least one allotment item must be provided in the batch',
        'any.required': 'Items array is required',
      }),
  }),
});

export const recordRefundValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Application ID must be a valid integer ID',
    }),
  }),
  [Segments.BODY]: Joi.object({
    refundAmount: Joi.number().positive().precision(2).optional(),
  }),
});

export const recordSaleValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Application ID must be a valid integer ID',
    }),
  }),
  [Segments.BODY]: Joi.object({
    salePrice: Joi.number().positive().precision(2).required().messages({
      'number.positive': 'Sale price must be a positive number',
      'any.required': 'Sale price is required',
    }),
    saleDate: Joi.string().pattern(DATE_REGEX).required().messages({
      'string.pattern.base': 'Sale date must be in YYYY-MM-DD format',
      'any.required': 'Sale date is required',
    }),
  }),
});

export const updateSettlementValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Application ID must be a valid integer ID',
    }),
  }),
  [Segments.BODY]: Joi.object({
    settlementStatusCode: Joi.string()
      .valid(...VALID_SETTLEMENT_STATUSES)
      .required()
      .messages({
        'any.only': `Settlement status must be one of: ${VALID_SETTLEMENT_STATUSES.join(', ')}`,
        'any.required': 'Settlement status code is required',
      }),
  }),
});

export const applicationIdParamValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Application ID must be a valid integer ID',
      'any.required': 'Application ID is required',
    }),
  }),
});

export const listApplicationQueryValidator = celebrate({
  [Segments.QUERY]: Joi.object({
    ipoId: Joi.number().integer().positive().optional(),
    dematAccountId: Joi.number().integer().positive().optional(),
    fundingSourceId: Joi.number().integer().positive().optional(),
    status: Joi.string()
      .valid(...VALID_STATUSES)
      .optional(),
    applicationType: Joi.string()
      .valid(...VALID_APPLICATION_TYPES)
      .optional(),
    category: Joi.string()
      .valid(...VALID_CATEGORIES)
      .optional(),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
  }),
});
