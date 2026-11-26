import { Joi, Segments, celebrate } from 'celebrate';

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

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
    id: Joi.number().integer().positive().required().messages({
      'number.base': 'Application ID must be a valid positive integer',
      'any.required': 'Application ID is required',
    }),
  }),
});
