import type { TaskHandler } from './types.js';
import { checkAllotmentOutStatusHandler } from './check-allotment-out-status.handler.js';
import { updateIpoStatusHandler } from './update-ipo-status.handler.js';
import { fetchUpcomingIposHandler } from './fetch-upcoming-ipos.handler.js';
import { updateIpoGmpHandler } from './update-ipo-gmp.handler.js';
import { updateSubscriptionDetailsHandler } from './update-subscription-details.handler.js';
import { fetchListingGainHandler } from './fetch-listing-gain.handler.js';
import { updateCurrentPriceHandler } from './update-current-price.handler.js';

export * from './types.js';
export { checkAllotmentOutStatusHandler } from './check-allotment-out-status.handler.js';
export { updateIpoStatusHandler } from './update-ipo-status.handler.js';
export { fetchUpcomingIposHandler } from './fetch-upcoming-ipos.handler.js';
export { updateIpoGmpHandler } from './update-ipo-gmp.handler.js';
export { updateSubscriptionDetailsHandler } from './update-subscription-details.handler.js';
export { fetchListingGainHandler } from './fetch-listing-gain.handler.js';
export { updateCurrentPriceHandler } from './update-current-price.handler.js';

/**
 * Registry of all scheduler task handlers.
 * Map the 'task_handler' string from the 'schedulers' database table to its function.
 */
export const taskHandlers: Record<string, TaskHandler> = {
  checkAllotmentOutStatus: checkAllotmentOutStatusHandler,
  check_allotment_out_status: checkAllotmentOutStatusHandler,
  updateIpoStatus: updateIpoStatusHandler,
  update_ipo_status: updateIpoStatusHandler,
  daily_ipo_status_update: updateIpoStatusHandler,
  fetchUpcomingIpos: fetchUpcomingIposHandler,
  fetch_upcoming_ipos: fetchUpcomingIposHandler,
  updateIpoGmp: updateIpoGmpHandler,
  update_ipo_gmp: updateIpoGmpHandler,
  updateGmpDetails: updateIpoGmpHandler,
  update_gmp_details: updateIpoGmpHandler,
  updateSubscriptionDetails: updateSubscriptionDetailsHandler,
  update_subscription_details: updateSubscriptionDetailsHandler,
  updateIpoSubscriptionDetails: updateSubscriptionDetailsHandler,
  update_ipo_subscription_details: updateSubscriptionDetailsHandler,
  fetchListingGain: fetchListingGainHandler,
  fetch_listing_gain: fetchListingGainHandler,
  updateListingGain: fetchListingGainHandler,
  update_listing_gain: fetchListingGainHandler,
  updateCurrentPrice: updateCurrentPriceHandler,
  update_current_price: updateCurrentPriceHandler,
  updateCurrentMarketPrice: updateCurrentPriceHandler,
  update_current_market_price: updateCurrentPriceHandler,
};

export function getTaskHandler(name: string): TaskHandler | undefined {
  return taskHandlers[name];
}
