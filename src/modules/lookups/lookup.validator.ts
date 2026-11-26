import { Joi, Segments, celebrate } from 'celebrate';

export const lookupParamsValidator = celebrate({
  [Segments.PARAMS]: Joi.object({
    code: Joi.string()
      .trim()
      .uppercase()
      .pattern(/^[A-Z0-9_]+$/)
      .required()
      .messages({
        'string.pattern.base':
          'Lookup code must contain only uppercase alphanumeric characters and underscores',
        'any.required': 'Lookup code is required',
      }),
  }),
});
