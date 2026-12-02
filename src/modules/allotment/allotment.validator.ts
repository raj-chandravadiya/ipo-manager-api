import { Joi, Segments, celebrate } from 'celebrate';

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const APP_REF_OR_ID_REGEX = /^(?:APP-)?0*[1-9]\d*$/i;

export const checkPanAllotmentValidator = celebrate({
  [Segments.BODY]: Joi.object({
    ipoId: Joi.number().integer().positive().required().messages({
      'number.base': 'IPO ID must be a valid positive integer',
      'any.required': 'IPO ID is required',
    }),
    pan: Joi.string().trim().uppercase().regex(PAN_REGEX).required().messages({
      'string.pattern.base': 'Invalid PAN format. Must be 10 characters (e.g., ABCDE1234F)',
      'any.required': 'PAN is required',
    }),
    force: Joi.boolean().optional(),
  }),
});

export const checkIpoDeclarationValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'IPO ID must be a valid positive integer',
      'any.required': 'IPO ID is required',
    }),
  }),
});

export const checkApplicationAllotmentValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    id: Joi.string().trim().regex(APP_REF_OR_ID_REGEX).required().messages({
      'string.pattern.base': 'Application ID/number must be a valid ID (e.g. 14 or APP-0014)',
      'any.required': 'Application ID is required',
    }),
  }),
  [Segments.BODY]: Joi.object({
    force: Joi.boolean().optional(),
  }).optional(),
  [Segments.QUERY]: Joi.object({
    force: Joi.boolean().optional(),
  }).optional(),
});

export const checkByApplicationNumberValidator = celebrate({
  [Segments.BODY]: Joi.object({
    applicationNumber: Joi.alternatives()
      .try(
        Joi.number().integer().positive(),
        Joi.string().trim().regex(APP_REF_OR_ID_REGEX),
      )
      .required()
      .messages({
        'any.required': 'applicationNumber is required',
        'string.pattern.base': 'applicationNumber must be a valid application number or ID (e.g. 14 or APP-0014)',
      }),
    force: Joi.boolean().optional(),
  }),
});
