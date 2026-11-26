import dotenv from 'dotenv';
import Joi from 'joi';

dotenv.config();

const envSchema = Joi.object({
  PORT: Joi.number().default(5000),
  NODE_ENV: Joi.string().valid('development', 'production').default('development'),
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().default(5432),
  DB_NAME: Joi.string().required(),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').default(''),
  DB_LOGGING: Joi.boolean().truthy('true', '1').falsy('false', '0').default(false),
  JWT_SECRET: Joi.string()
    .min(16)
    .default('super_secret_jwt_key_replace_in_production_min_32_characters'),
  JWT_EXPIRES_IN: Joi.string().default('1h'),
  CORS_ORIGIN: Joi.string().default('*'),
}).unknown(true);

const { error, value: envVars } = envSchema.validate(process.env);

if (error) {
  throw new Error(`Config validation error: ${error.message}`);
}

export const env = {
  port: Number(envVars.PORT),
  nodeEnv: envVars.NODE_ENV as 'development' | 'production',
  isProduction: envVars.NODE_ENV === 'production',
  database: {
    host: envVars.DB_HOST as string,
    port: Number(envVars.DB_PORT),
    name: envVars.DB_NAME as string,
    user: envVars.DB_USER as string,
    password: envVars.DB_PASSWORD as string,
    logging: Boolean(envVars.DB_LOGGING),
  },
  jwt: {
    secret: envVars.JWT_SECRET as string,
    expiresIn: envVars.JWT_EXPIRES_IN as string,
  },
  cors: {
    origin: envVars.CORS_ORIGIN as string,
  },
};
