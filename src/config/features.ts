import { env } from './env.js';

/**
 * Feature flag controlling ipopremium.in scraping, schedulers, and market data responses.
 * Controlled via ENABLE_IPO_PREMIUM_FEATURES=true|false in api/.env (defaults to false).
 */
export const ENABLE_IPO_PREMIUM_FEATURES = env.features.enableIpoPremiumFeatures;
