import { Joi, Segments, celebrate } from 'celebrate';

export const registerValidator = celebrate({
  [Segments.BODY]: Joi.object({
    name: Joi.string().trim().min(2).max(100).required().messages({
      'string.empty': 'Name cannot be empty',
      'string.min': 'Name must be at least 2 characters long',
      'string.max': 'Name cannot exceed 100 characters',
      'any.required': 'Name is required',
    }),
    email: Joi.string().trim().lowercase().email().max(255).required().messages({
      'string.email': 'Valid email address is required',
      'any.required': 'Email is required',
    }),
    password: Joi.string()
      .min(8)
      .max(64)
      .pattern(/^(?=.*[A-Za-z])(?=.*\d)/)
      .required()
      .messages({
        'string.min': 'Password must be at least 8 characters long',
        'string.pattern.base': 'Password must contain at least one letter and one number',
        'any.required': 'Password is required',
      }),
    panNumber: Joi.string()
      .trim()
      .uppercase()
      .pattern(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/)
      .required()
      .messages({
        'string.pattern.base':
          'PAN number must be a valid 10-character Indian PAN (e.g. ABCDE1234F)',
        'any.required': 'PAN number is required',
      }),
    mobileNumber: Joi.string()
      .trim()
      .pattern(/^[6-9]\d{9}$/)
      .required()
      .messages({
        'string.pattern.base': 'Mobile number must be a valid 10-digit Indian mobile number',
        'any.required': 'Mobile number is required',
      }),
  }),
});

export const loginValidator = celebrate({
  [Segments.BODY]: Joi.object({
    email: Joi.string().trim().lowercase().email().required().messages({
      'string.email': 'Valid email address is required',
      'any.required': 'Email is required',
    }),
    password: Joi.string().required().messages({
      'any.required': 'Password is required',
    }),
  }),
});

export const updateProfileValidator = celebrate({
  [Segments.BODY]: Joi.object({
    name: Joi.string().trim().min(2).max(100).required().messages({
      'string.empty': 'Name cannot be empty',
      'string.min': 'Name must be at least 2 characters long',
      'string.max': 'Name cannot exceed 100 characters',
      'any.required': 'Name is required',
    }),
    mobileNumber: Joi.string()
      .trim()
      .pattern(/^[6-9]\d{9}$/)
      .required()
      .messages({
        'string.pattern.base': 'Mobile number must be a valid 10-digit Indian mobile number',
        'any.required': 'Mobile number is required',
      }),
  }),
});

export const changePasswordValidator = celebrate({
  [Segments.BODY]: Joi.object({
    currentPassword: Joi.string().required().messages({
      'string.empty': 'Current password cannot be empty',
      'any.required': 'Current password is required',
    }),
    newPassword: Joi.string()
      .min(8)
      .max(64)
      .pattern(/^(?=.*[A-Za-z])(?=.*\d)/)
      .required()
      .messages({
        'string.min': 'New password must be at least 8 characters long',
        'string.pattern.base': 'New password must contain at least one letter and one number',
        'any.required': 'New password is required',
      }),
  }),
});

export const verifyEmailOtpValidator = celebrate({
  [Segments.BODY]: Joi.object({
    email: Joi.string().trim().lowercase().email().max(255).required().messages({
      'string.email': 'Valid email address is required',
      'any.required': 'Email is required',
    }),
    otp: Joi.string()
      .trim()
      .pattern(/^\d{6}$/)
      .required()
      .messages({
        'string.pattern.base': 'Verification code must be a valid 6-digit OTP',
        'any.required': 'Verification code is required',
      }),
  }),
});

export const resendEmailOtpValidator = celebrate({
  [Segments.BODY]: Joi.object({
    email: Joi.string().trim().lowercase().email().max(255).required().messages({
      'string.email': 'Valid email address is required',
      'any.required': 'Email is required',
    }),
  }),
});

export const forgotPasswordValidator = celebrate({
  [Segments.BODY]: Joi.object({
    email: Joi.string().trim().lowercase().email().max(255).required().messages({
      'string.email': 'Valid email address is required',
      'any.required': 'Email is required',
    }),
  }),
});

export const resetPasswordValidator = celebrate({
  [Segments.BODY]: Joi.object({
    email: Joi.string().trim().lowercase().email().max(255).required().messages({
      'string.email': 'Valid email address is required',
      'any.required': 'Email is required',
    }),
    otp: Joi.string()
      .trim()
      .pattern(/^\d{6}$/)
      .required()
      .messages({
        'string.pattern.base': 'Verification code must be a valid 6-digit OTP',
        'any.required': 'Verification code is required',
      }),
    newPassword: Joi.string()
      .min(8)
      .max(64)
      .pattern(/^(?=.*[A-Za-z])(?=.*\d)/)
      .required()
      .messages({
        'string.min': 'New password must be at least 8 characters long',
        'string.pattern.base': 'New password must contain at least one letter and one number',
        'any.required': 'New password is required',
      }),
  }),
});
