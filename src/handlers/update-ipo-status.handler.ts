import { Op } from 'sequelize';
import { Ipo } from '../modules/ipos/ipo.model.js';
import { LookupDetail } from '../modules/lookups/lookup-detail.model.js';
import { Lookup } from '../modules/lookups/lookup.model.js';
import type { TaskContext } from './types.js';

/**
 * Calculates next calendar day in YYYY-MM-DD format
 */
function getNextDay(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Scheduler handler: "updateIpoStatus"
 *
 * Runs daily at 00:05 AM to automatically transition IPO status based on issue dates:
 * 1. If Current Date = Open Date -> OPEN
 * 2. If Current Date = Close Date + 1 -> CLOSED
 * 3. If Current Date = Listing Date -> LISTED
 *
 * Smart query filter:
 * Only reads IPOs where OPEN_DATE <= CURRENT_DATE <= LISTING_DATE (and status != LISTED)
 * to avoid scanning already listed IPOs.
 */
export async function updateIpoStatusHandler(context: TaskContext) {
  context.log('Starting daily IPO status update scheduler...');

  // 1. Resolve lookup status IDs for IPO_STATUS
  const statusDetails = await LookupDetail.findAll({
    include: [{ model: Lookup, as: 'lookup', where: { code: 'IPO_STATUS' } }],
  });

  const statusMap: Record<string, number> = {};
  for (const item of statusDetails) {
    statusMap[item.code] = item.id;
  }

  const OPEN_ID = statusMap.OPEN || 6;
  const CLOSED_ID = statusMap.CLOSED || 7;
  const ALLOTTED_ID = statusMap.ALLOTTED || 8;
  const LISTED_ID = statusMap.LISTED || 9;

  // 2. Current date in India timezone (YYYY-MM-DD)
  const currentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  context.log(`Evaluating IPO status transitions for current date: ${currentDate}...`);

  // 3. Smart query filter: OPEN DATE <= CURRENT DATE <= LISTING DATE (and not already LISTED)
  const ipos = await Ipo.findAll({
    where: {
      openDate: {
        [Op.lte]: currentDate,
      },
      [Op.or]: [
        { listingDate: { [Op.gte]: currentDate } },
        { listingDate: null },
      ],
      statusId: {
        [Op.ne]: LISTED_ID,
      },
    },
    include: [{ model: LookupDetail, as: 'status' }],
    order: [['openDate', 'ASC']],
  });

  if (ipos.length === 0) {
    context.log(`No active IPOs requiring status evaluation on ${currentDate}.`);
    return {
      success: true,
      currentDate,
      totalEvaluated: 0,
      updatedCount: 0,
      message: 'No active IPOs found between open date and listing date.',
    };
  }

  context.log(`Found ${ipos.length} in-flight IPO(s) to evaluate.`);

  const updates: Array<{
    ipoId: number;
    companyName: string;
    previousStatus: string;
    newStatus: string;
    reason: string;
  }> = [];

  for (const ipo of ipos) {
    const currentStatusId = ipo.statusId;
    const currentStatusCode = ipo.status?.code || 'UNKNOWN';
    let targetStatusId: number | null = null;
    let targetStatusCode = '';
    let reason = '';

    const closeDatePlusOne = getNextDay(ipo.closeDate);

    // Rule 3: If current date = Listing Date -> LISTED
    if (ipo.listingDate && currentDate >= ipo.listingDate) {
      if (currentStatusId !== LISTED_ID) {
        targetStatusId = LISTED_ID;
        targetStatusCode = 'LISTED';
        reason = `Current date (${currentDate}) reached listing date (${ipo.listingDate}).`;
      }
    }
    // Rule 2: If current date = Close Date + 1 -> CLOSED
    // Only transition if currently OPEN (do not overwrite if already ALLOTTED or LISTED)
    else if (currentDate >= closeDatePlusOne) {
      if (
        currentStatusId === OPEN_ID ||
        (currentStatusId !== CLOSED_ID && currentStatusId !== ALLOTTED_ID && currentStatusId !== LISTED_ID)
      ) {
        targetStatusId = CLOSED_ID;
        targetStatusCode = 'CLOSED';
        reason = `Current date (${currentDate}) reached close date + 1 (${closeDatePlusOne}).`;
      }
    }
    // Rule 1: If current date = Open Date -> OPEN
    else if (currentDate >= ipo.openDate && currentDate <= ipo.closeDate) {
      if (
        currentStatusId !== OPEN_ID &&
        currentStatusId !== CLOSED_ID &&
        currentStatusId !== ALLOTTED_ID &&
        currentStatusId !== LISTED_ID
      ) {
        targetStatusId = OPEN_ID;
        targetStatusCode = 'OPEN';
        reason = `Current date (${currentDate}) reached open date (${ipo.openDate}).`;
      }
    }

    if (targetStatusId && targetStatusId !== currentStatusId) {
      context.log(
        `✓ Updating IPO "${ipo.companyName}" (ID: ${ipo.id}): ${currentStatusCode} -> ${targetStatusCode} (${reason})`,
      );

      ipo.statusId = targetStatusId;
      await ipo.save();

      updates.push({
        ipoId: ipo.id,
        companyName: ipo.companyName,
        previousStatus: currentStatusCode,
        newStatus: targetStatusCode,
        reason,
      });
    }
  }

  context.log(`Completed status update run: ${updates.length} IPO(s) transitioned.`);

  return {
    success: true,
    currentDate,
    totalEvaluated: ipos.length,
    updatedCount: updates.length,
    updates,
  };
}
