import { Joi, Segments, celebrate } from 'celebrate';

export const createDematAccountValidator = celebrate({
  [Segments.BODY]: Joi.object({
    holderTypeCode: Joi.string().valid('OWN', 'FAMILY_FRIEND', 'THIRD_PARTY').required().messages({
      'any.only': 'Account holder type must be OWN, FAMILY_FRIEND, or THIRD_PARTY',
      'any.required': 'Account holder type is required',
    }),
    holderName: Joi.string()
      .trim()
      .min(2)
      .max(150)
      .when('holderTypeCode', {
        is: Joi.valid('FAMILY_FRIEND', 'THIRD_PARTY'),
        then: Joi.required(),
        otherwise: Joi.optional().allow('', null),
      }),
    panNumber: Joi.string()
      .trim()
      .uppercase()
      .pattern(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/)
      .when('holderTypeCode', {
        is: 'FAMILY_FRIEND',
        then: Joi.required(),
        otherwise: Joi.optional().allow('', null),
      })
      .messages({
        'string.pattern.base': 'PAN must be a valid 10-character Indian PAN (e.g. ABCDE1234F)',
      }),
    mobileNumber: Joi.string()
      .trim()
      .pattern(/^[6-9]\d{9}$/)
      .when('holderTypeCode', {
        is: Joi.valid('FAMILY_FRIEND', 'THIRD_PARTY'),
        then: Joi.required(),
        otherwise: Joi.optional().allow('', null),
      })
      .messages({
        'string.pattern.base': 'Mobile number must be a valid 10-digit Indian mobile number',
      }),
  }),
});

export const updateDematAccountValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Invalid Demat Account ID format. Must be a valid integer ID',
      'any.required': 'Demat Account ID is required',
    }),
  }),
  [Segments.BODY]: Joi.object({
    holderTypeCode: Joi.string().valid('FAMILY_FRIEND', 'THIRD_PARTY').optional().messages({
      'any.only': 'Account holder type must be FAMILY_FRIEND or THIRD_PARTY',
    }),
    holderName: Joi.string().trim().min(2).max(150).optional(),
    panNumber: Joi.string()
      .trim()
      .uppercase()
      .pattern(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/)
      .optional()
      .allow('', null)
      .messages({
        'string.pattern.base': 'PAN must be a valid 10-character Indian PAN (e.g. ABCDE1234F)',
      }),
    mobileNumber: Joi.string()
      .trim()
      .pattern(/^[6-9]\d{9}$/)
      .optional()
      .messages({
        'string.pattern.base': 'Mobile number must be a valid 10-digit Indian mobile number',
      }),
  }),
});

export const deleteDematAccountValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Invalid Demat Account ID format. Must be a valid integer ID',
      'any.required': 'Demat Account ID is required',
    }),
  }),
  [Segments.QUERY]: Joi.object({
    force: Joi.boolean().optional(),
  }),
});

export const dematIdParamValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Invalid Demat Account ID format. Must be a valid integer ID',
      'any.required': 'Demat Account ID is required',
    }),
  }),
});

export const listDematQueryValidator = celebrate({
  [Segments.QUERY]: Joi.object({
    holderType: Joi.string().valid('OWN', 'FAMILY_FRIEND', 'THIRD_PARTY').optional(),
  }),
});
