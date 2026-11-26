import { Joi, Segments, celebrate } from 'celebrate';

const VALID_BANKS = ['HDFC', 'SBI', 'ICICI', 'AXIS', 'KOTAK', 'PNB', 'BOB', 'OTHER'];
const UPI_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

export const createFundingSourceValidator = celebrate({
  [Segments.BODY]: Joi.object({
    sourceTypeCode: Joi.string().valid('EXISTING_INVESTOR', 'OTHER_INVESTOR').required().messages({
      'any.only': 'Source type must be either EXISTING_INVESTOR or OTHER_INVESTOR',
      'any.required': 'Source type code is required',
    }),
    dematAccountId: Joi.number()
      .integer()
      .positive()
      .when('sourceTypeCode', {
        is: 'EXISTING_INVESTOR',
        then: Joi.required(),
        otherwise: Joi.optional().allow(null),
      })
      .messages({
        'number.base': 'Demat account ID must be a valid integer ID',
        'any.required': 'Demat account ID is required when source type is EXISTING_INVESTOR',
      }),
    investorName: Joi.string()
      .trim()
      .min(2)
      .max(150)
      .when('sourceTypeCode', {
        is: 'OTHER_INVESTOR',
        then: Joi.required(),
        otherwise: Joi.optional().allow('', null),
      })
      .messages({
        'any.required': 'Investor name is required when source type is OTHER_INVESTOR',
      }),
    mobileNumber: Joi.string()
      .trim()
      .pattern(/^[6-9]\d{9}$/)
      .when('sourceTypeCode', {
        is: 'OTHER_INVESTOR',
        then: Joi.required(),
        otherwise: Joi.optional().allow('', null),
      })
      .messages({
        'string.pattern.base': 'Mobile number must be a valid 10-digit Indian mobile number',
        'any.required': 'Mobile number is required for Other Investor funding source',
      }),
    bankCode: Joi.string()
      .uppercase()
      .valid(...VALID_BANKS)
      .required()
      .messages({
        'any.only': `Bank must be one of: ${VALID_BANKS.join(', ')}`,
        'any.required': 'Bank code is required',
      }),
    fundingMethodCode: Joi.string().valid('UPI', 'NETBANKING').required().messages({
      'any.only': 'Funding method must be either UPI or NETBANKING',
      'any.required': 'Funding method is required',
    }),
    upiId: Joi.string()
      .trim()
      .pattern(UPI_REGEX)
      .when('fundingMethodCode', {
        is: 'UPI',
        then: Joi.required(),
        otherwise: Joi.optional().allow('', null),
      })
      .messages({
        'string.pattern.base': 'UPI ID format must be valid (e.g. user@bank or name@okhdfcbank)',
        'any.required': 'UPI ID is required when funding method is UPI',
      }),
    accountLastFour: Joi.string()
      .trim()
      .pattern(/^\d{4}$/)
      .when('fundingMethodCode', {
        is: 'NETBANKING',
        then: Joi.required(),
        otherwise: Joi.optional().allow('', null),
      })
      .messages({
        'string.pattern.base': 'Account last four must be exactly 4 numeric digits',
        'any.required': 'Account last four digits are required when funding method is NETBANKING',
      }),
  }),
});

export const updateFundingSourceValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Invalid Funding Source ID format. Must be a valid integer ID',
      'any.required': 'Funding Source ID is required',
    }),
  }),
  [Segments.BODY]: Joi.object({
    bankCode: Joi.string()
      .uppercase()
      .valid(...VALID_BANKS)
      .optional()
      .messages({
        'any.only': `Bank must be one of: ${VALID_BANKS.join(', ')}`,
      }),
    fundingMethodCode: Joi.string().valid('UPI', 'NETBANKING').optional(),
    upiId: Joi.string().trim().pattern(UPI_REGEX).optional().allow(null).messages({
      'string.pattern.base': 'UPI ID format must be valid (e.g. user@bank)',
    }),
    accountLastFour: Joi.string()
      .trim()
      .pattern(/^\d{4}$/)
      .optional()
      .allow(null)
      .messages({
        'string.pattern.base': 'Account last four must be exactly 4 numeric digits',
      }),
    investorName: Joi.string().trim().min(2).max(150).optional(),
    mobileNumber: Joi.string()
      .trim()
      .pattern(/^[6-9]\d{9}$/)
      .optional()
      .allow('', null)
      .messages({
        'string.pattern.base': 'Mobile number must be a valid 10-digit Indian mobile number',
      }),
    dematAccountId: Joi.number().integer().positive().optional().allow(null),
  }),
});

export const fundingSourceIdParamValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Invalid Funding Source ID format. Must be a valid integer ID',
      'any.required': 'Funding Source ID is required',
    }),
  }),
});

export const listFundingSourceQueryValidator = celebrate({
  [Segments.QUERY]: Joi.object({
    sourceType: Joi.string().valid('EXISTING_INVESTOR', 'OTHER_INVESTOR').optional(),
    bank: Joi.string().uppercase().optional(),
    fundingMethod: Joi.string().valid('UPI', 'NETBANKING').optional(),
  }),
});
