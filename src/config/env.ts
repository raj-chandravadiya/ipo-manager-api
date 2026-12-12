import dotenv from "dotenv";
import Joi from "joi";

dotenv.config();

const envSchema = Joi.object({
	PORT: Joi.number().default(5000),
	HOST: Joi.string().default("0.0.0.0"),
	NODE_ENV: Joi.string()
		.valid("development", "production", "test")
		.default("development"),
	DATABASE_URL: Joi.string().uri().allow("").optional(),
	DB_HOST: Joi.string().default("localhost"),
	DB_PORT: Joi.number().default(5432),
	DB_NAME: Joi.string().when("DATABASE_URL", {
		is: Joi.exist().not(""),
		then: Joi.optional().allow(""),
		otherwise: Joi.required(),
	}),
	DB_USER: Joi.string().when("DATABASE_URL", {
		is: Joi.exist().not(""),
		then: Joi.optional().allow(""),
		otherwise: Joi.required(),
	}),
	DB_PASSWORD: Joi.string().allow("").default(""),
	DB_LOGGING: Joi.boolean()
		.truthy("true", "1")
		.falsy("false", "0")
		.default(false),
	DB_SSL: Joi.boolean().truthy("true", "1").falsy("false", "0").default(false),
	DB_POOL_MAX: Joi.number().default(20),
	DB_POOL_MIN: Joi.number().default(2),
	JWT_SECRET: Joi.string()
		.min(16)
		.default("super_secret_jwt_key_replace_in_production_min_32_characters"),
	JWT_EXPIRES_IN: Joi.string().default("24h"),
	CORS_ORIGIN: Joi.string().default("*"),
	ENABLE_IPO_PREMIUM_FEATURES: Joi.boolean()
		.truthy("true", "1")
		.falsy("false", "0")
		.default(false),
}).unknown(true);

const { error, value: envVars } = envSchema.validate(process.env);

if (error) {
	throw new Error(`Config validation error: ${error.message}`);
}

export const env = {
	port: Number(envVars.PORT),
	host: envVars.HOST as string,
	nodeEnv: envVars.NODE_ENV as "development" | "production" | "test",
	isProduction: envVars.NODE_ENV === "production",
	database: {
		url: (envVars.DATABASE_URL as string) || undefined,
		host: envVars.DB_HOST as string,
		port: Number(envVars.DB_PORT),
		name: (envVars.DB_NAME as string) || "",
		user: (envVars.DB_USER as string) || "",
		password: (envVars.DB_PASSWORD as string) || "",
		logging: Boolean(envVars.DB_LOGGING),
		ssl: Boolean(envVars.DB_SSL),
		poolMax: Number(envVars.DB_POOL_MAX),
		poolMin: Number(envVars.DB_POOL_MIN),
	},
	jwt: {
		secret: envVars.JWT_SECRET as string,
		expiresIn: envVars.JWT_EXPIRES_IN as string,
	},
	cors: {
		origin: envVars.CORS_ORIGIN as string,
	},
	features: {
		enableIpoPremiumFeatures: Boolean(envVars.ENABLE_IPO_PREMIUM_FEATURES),
	},
};
