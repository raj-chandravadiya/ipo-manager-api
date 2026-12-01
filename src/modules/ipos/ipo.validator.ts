import { Joi, Segments, celebrate } from 'celebrate';

export const createIpoValidator = celebrate({
  [Segments.BODY]: Joi.object({
    companyName: Joi.string().trim().max(255).required().messages({
      'any.required': 'Company name is required',
    }),
    symbol: Joi.string().trim().uppercase().max(50).optional().allow('', null),
    ipoTypeCode: Joi.string().valid('MAIN_BOARD', 'SME').required().messages({
      'any.only': 'IPO type must be MAIN_BOARD or SME',
      'any.required': 'IPO type is required',
    }),
    statusCode: Joi.string()
      .valid('UPCOMING', 'OPEN', 'CLOSED', 'ALLOTTED', 'LISTED')
      .required()
      .messages({
        'any.only': 'Status must be UPCOMING, OPEN, CLOSED, ALLOTTED, or LISTED',
        'any.required': 'Status is required',
      }),
    minPrice: Joi.number().positive().precision(2).required().messages({
      'number.positive': 'Minimum price must be greater than zero',
      'any.required': 'Minimum price is required',
    }),
    maxPrice: Joi.number().positive().precision(2).required().messages({
      'number.positive': 'Maximum price must be greater than zero',
      'any.required': 'Maximum price is required',
    }),
    lotSize: Joi.number().integer().min(1).required().messages({
      'number.min': 'Lot size must be at least 1',
      'any.required': 'Lot size is required',
    }),
    issueSize: Joi.number().positive().precision(2).optional().allow(null),
    gmpPrice: Joi.number().precision(2).optional().default(0),
    gmpPercentage: Joi.number().precision(2).optional().allow(null),
    listingPrice: Joi.number().positive().precision(2).optional().allow(null),
    listingPercentage: Joi.number().precision(2).optional().allow(null),
    currentPrice: Joi.number().positive().precision(2).optional().allow(null),
    currentPercentage: Joi.number().precision(2).optional().allow(null),
    openDate: Joi.string()
      .isoDate()
      .required()
      .messages({ 'any.required': 'Open date is required' }),
    closeDate: Joi.string()
      .isoDate()
      .required()
      .messages({ 'any.required': 'Close date is required' }),
    allotmentDate: Joi.string().isoDate().optional().allow('', null),
    listingDate: Joi.string().isoDate().optional().allow('', null),
    leadManagers: Joi.string().trim().optional().allow('', null),
    registrar: Joi.string().trim().max(255).optional().allow('', null),
    registrarUrl: Joi.string().trim().uri().optional().allow('', null),
  }),
});

export const updateIpoValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Invalid IPO ID format. Must be a valid integer ID',
      'any.required': 'IPO ID is required',
    }),
  }),
  [Segments.BODY]: Joi.object({
    companyName: Joi.string().trim().max(255).optional(),
    symbol: Joi.string().trim().uppercase().max(50).optional().allow('', null),
    ipoTypeCode: Joi.string().valid('MAIN_BOARD', 'SME').optional(),
    statusCode: Joi.string().valid('UPCOMING', 'OPEN', 'CLOSED', 'ALLOTTED', 'LISTED').optional(),
    minPrice: Joi.number().positive().precision(2).optional(),
    maxPrice: Joi.number().positive().precision(2).optional(),
    lotSize: Joi.number().integer().min(1).optional(),
    issueSize: Joi.number().positive().precision(2).optional().allow(null),
    gmpPrice: Joi.number().precision(2).optional(),
    gmpPercentage: Joi.number().precision(2).optional().allow(null),
    listingPrice: Joi.number().positive().precision(2).optional().allow(null),
    listingPercentage: Joi.number().precision(2).optional().allow(null),
    currentPrice: Joi.number().positive().precision(2).optional().allow(null),
    currentPercentage: Joi.number().precision(2).optional().allow(null),
    openDate: Joi.string().isoDate().optional(),
    closeDate: Joi.string().isoDate().optional(),
    allotmentDate: Joi.string().isoDate().optional().allow('', null),
    listingDate: Joi.string().isoDate().optional().allow('', null),
    leadManagers: Joi.string().trim().optional().allow('', null),
    registrar: Joi.string().trim().max(255).optional().allow('', null),
    registrarUrl: Joi.string().trim().uri().optional().allow('', null),
  }),
});

export const listIposQueryValidator = celebrate({
  [Segments.QUERY]: Joi.object({
    status: Joi.string().valid('ALL', 'UPCOMING', 'OPEN', 'CLOSED', 'ALLOTTED', 'LISTED').optional(),
    ipoType: Joi.string().valid('ALL', 'MAIN_BOARD', 'SME').optional(),
    search: Joi.string().trim().max(100).optional().allow(''),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
  }),
});

export const ipoIdParamValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Invalid IPO ID format. Must be a valid integer ID',
      'any.required': 'IPO ID is required',
    }),
  }),
});

export const batchCurrentPricesValidator = celebrate({
  [Segments.BODY]: Joi.object({
    ipoIds: Joi.array()
      .items(Joi.number().integer().positive())
      .min(1)
      .max(100)
      .required()
      .messages({
        'any.required': 'ipoIds array is required',
        'array.min': 'At least one IPO ID must be provided',
        'array.max': 'Cannot request more than 100 IPO IDs at once',
      }),
  }),
});
