/**
 * Feature flags for temporary / toggleable backend capabilities.
 * Set ENABLE_IPO_PREMIUM_FEATURES=true in environment when ipopremium.in access is restored.
 */
export const ENABLE_IPO_PREMIUM_FEATURES =
  process.env.ENABLE_IPO_PREMIUM_FEATURES === 'true';
