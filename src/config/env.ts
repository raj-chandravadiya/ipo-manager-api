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
	EMAIL_PROVIDER: Joi.string()
		.uppercase()
		.valid("SMTP", "CONSOLE")
		.default("SMTP"),
	EMAIL_FROM: Joi.string().allow("").default(""),
	EMAIL_REPLY_TO: Joi.string().allow("").default(""),
	SMTP_HOST: Joi.string().trim().default("smtp.gmail.com"),
	SMTP_PORT: Joi.number().integer().min(1).max(65535).default(465),
	SMTP_SECURE: Joi.boolean().truthy("true", "1").falsy("false", "0").optional(),
	SMTP_USER: Joi.string().trim().allow("").default(""),
	SMTP_PASS: Joi.string().allow("").default(""),
	OTP_EXPIRY_MINUTES: Joi.number().integer().min(1).max(60).default(10),
}).unknown(true);

const { error, value: envVars } = envSchema.validate(process.env);

if (error) {
	throw new Error(`Config validation error: ${error.message}`);
}

export function normalizeCorsOrigin(origin: string): string {
	return origin.trim().replace(/\/+$/, "").toLowerCase();
}

function parseCorsOrigins(raw: string): string[] {
	return raw
		.split(",")
		.map((item) => normalizeCorsOrigin(item))
		.filter(Boolean);
}

const rawCorsOrigin = envVars.CORS_ORIGIN as string;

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
		origin: rawCorsOrigin,
		origins: parseCorsOrigins(rawCorsOrigin),
	},
	features: {
		enableIpoPremiumFeatures: Boolean(envVars.ENABLE_IPO_PREMIUM_FEATURES),
	},
	email: {
		provider: envVars.EMAIL_PROVIDER as "SMTP" | "CONSOLE",
		from:
			(envVars.EMAIL_FROM as string) ||
			(envVars.SMTP_USER
				? `IPO Manager <${envVars.SMTP_USER as string}>`
				: "IPO Manager <no-reply@ipomanager.local>"),
		replyTo: (envVars.EMAIL_REPLY_TO as string) || undefined,
		smtp: {
			host: envVars.SMTP_HOST as string,
			port: Number(envVars.SMTP_PORT),
			secure:
				envVars.SMTP_SECURE !== undefined
					? Boolean(envVars.SMTP_SECURE)
					: Number(envVars.SMTP_PORT) === 465,
			user: (envVars.SMTP_USER as string) || "",
			pass: (envVars.SMTP_PASS as string) || "",
		},
	},
	otp: {
		expiryMinutes: Number(envVars.OTP_EXPIRY_MINUTES),
	},
};
