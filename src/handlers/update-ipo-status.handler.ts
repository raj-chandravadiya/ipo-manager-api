import { Op } from 'sequelize';
import { AllotmentCheck } from '../modules/allotment/allotment-check.model.js';
import { allotmentService } from '../modules/allotment/allotment.service.js';
import { IpoApplication } from '../modules/applications/application.model.js';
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

interface ApplicationTransitionUpdate {
  applicationId: number;
  ipoId: number;
  previousStatus: string;
  newStatus: 'LISTED' | 'CLOSED';
  allotmentStatus: string;
}

/**
 * Ensures an application linked to a newly LISTED IPO has an allotment check,
 * then transitions ALLOTTED applications to LISTED and NOT_ALLOTTED applications to CLOSED.
 */
async function syncListedIpoApplicationStatus(
  app: IpoApplication,
  ids: {
    appListedStatusId: number;
    appClosedStatusId: number;
    appSettledStatusId: number;
  },
  log: TaskContext['log'],
): Promise<ApplicationTransitionUpdate | null> {
  const { appListedStatusId, appClosedStatusId, appSettledStatusId } = ids;

  if (
    app.statusId === appSettledStatusId ||
    app.statusId === appListedStatusId ||
    app.statusId === appClosedStatusId
  ) {
    return null;
  }

  const previousStatus = app.status?.code || 'UNKNOWN';
  let existingCheck = await AllotmentCheck.findOne({
    where: { applicationId: app.id },
  });
  let allotmentStatus: string | null = existingCheck?.status || null;

  // If allotment status has not been resolved (missing or still pending/unavailable), check registrar first
  if (
    !existingCheck ||
    (existingCheck.status !== 'ALLOTTED' && existingCheck.status !== 'NOT_ALLOTTED')
  ) {
    try {
      log(
        `  -> Allotment status not finalized for application #${app.id} (IPO #${app.ipoId}, current check: ${existingCheck?.status || 'NONE'}). Checking allotment first...`,
      );
      const checkResult = await allotmentService.checkApplicationAllotment(app.id, undefined, {
        force: Boolean(existingCheck),
      });
      allotmentStatus = checkResult.status;
      existingCheck = await AllotmentCheck.findOne({
        where: { applicationId: app.id },
      });
      if (existingCheck?.status) {
        allotmentStatus = existingCheck.status;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      log(`  ! Allotment check failed for application #${app.id}: ${errMsg}`);
      return null;
    }
  }

  if (allotmentStatus === 'ALLOTTED') {
    await app.update({ statusId: appListedStatusId });
    log(
      `  ✓ Application #${app.id} (ALLOTTED) updated: ${previousStatus} -> LISTED`,
    );
    return {
      applicationId: app.id,
      ipoId: app.ipoId,
      previousStatus,
      newStatus: 'LISTED',
      allotmentStatus,
    };
  }

  if (allotmentStatus === 'NOT_ALLOTTED') {
    await app.update({
      statusId: appClosedStatusId,
      closedAt: app.closedAt ?? new Date(),
    });
    log(
      `  ✓ Application #${app.id} (NOT_ALLOTTED) updated: ${previousStatus} -> CLOSED`,
    );
    return {
      applicationId: app.id,
      ipoId: app.ipoId,
      previousStatus,
      newStatus: 'CLOSED',
      allotmentStatus,
    };
  }

  log(
    `  - Application #${app.id} allotment status is '${allotmentStatus || 'UNKNOWN'}'; keeping status ${previousStatus}.`,
  );
  return null;
}

/**
 * Scheduler handler: "updateIpoStatus"
 *
 * Runs daily at 00:02 AM to automatically transition IPO and application statuses:
 * 1. If Current Date >= Open Date and <= Close Date -> OPEN
 * 2. If Current Date >= Close Date + 1 -> CLOSED
 * 3. For ALLOTTED IPOs where Listing Date matches/reached Current Date -> LISTED,
 *    and for all related applications: check allotment status if unchecked, then
 *    transition ALLOTTED -> LISTED and NOT_ALLOTTED -> CLOSED.
 */
export async function updateIpoStatusHandler(context: TaskContext) {
  context.log('Starting daily IPO status update scheduler...');

  // 1. Resolve lookup status IDs for IPO_STATUS and APPLICATION_STATUS
  const [statusDetails, appStatusDetails] = await Promise.all([
    LookupDetail.findAll({
      include: [{ model: Lookup, as: 'lookup', where: { code: 'IPO_STATUS' } }],
    }),
    LookupDetail.findAll({
      include: [{ model: Lookup, as: 'lookup', where: { code: 'APPLICATION_STATUS' } }],
    }),
  ]);

  const statusMap: Record<string, number> = {};
  for (const item of statusDetails) {
    statusMap[item.code] = Number(item.id);
  }

  const appStatusMap: Record<string, number> = {};
  for (const item of appStatusDetails) {
    appStatusMap[item.code] = Number(item.id);
  }

  const OPEN_ID = statusMap.OPEN || 6;
  const CLOSED_ID = statusMap.CLOSED || 7;
  const ALLOTTED_ID = statusMap.ALLOTTED || 8;
  const LISTED_ID = statusMap.LISTED || 9;

  const APP_LISTED_ID = appStatusMap.LISTED || 52;
  const APP_SETTLED_ID = appStatusMap.SETTLED || 53;
  const APP_CLOSED_ID = appStatusMap.CLOSED || 54;

  // 2. Current date in India timezone (YYYY-MM-DD)
  const currentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  context.log(`Evaluating IPO status transitions for current date: ${currentDate}...`);

  const updates: Array<{
    ipoId: number;
    companyName: string;
    previousStatus: string;
    newStatus: string;
    reason: string;
  }> = [];
  const applicationUpdates: ApplicationTransitionUpdate[] = [];

  // 3. Query non-ALLOTTED, non-LISTED IPOs where openDate <= currentDate
  const ipos = await Ipo.findAll({
    where: {
      openDate: {
        [Op.lte]: currentDate,
      },
      statusId: {
        [Op.notIn]: [ALLOTTED_ID, LISTED_ID],
      },
    },
    include: [{ model: LookupDetail, as: 'status' }],
    order: [['openDate', 'ASC']],
  });

  if (ipos.length === 0) {
    context.log(`No active UPCOMING/OPEN IPOs requiring status evaluation on ${currentDate}.`);
  } else {
    context.log(`Found ${ipos.length} in-flight IPO(s) to evaluate.`);
  }

  for (const ipo of ipos) {
    const currentStatusId = Number(ipo.statusId);
    const currentStatusCode = ipo.status?.code || 'UNKNOWN';
    let targetStatusId: number | null = null;
    let targetStatusCode = '';
    let reason = '';

    const closeDatePlusOne = getNextDay(ipo.closeDate);

    // Rule 2: If current date >= Close Date + 1 -> CLOSED
    // Only transition if currently OPEN/UPCOMING (do not overwrite if already ALLOTTED or LISTED)
    if (currentDate >= closeDatePlusOne) {
      if (
        currentStatusId === OPEN_ID ||
        (currentStatusId !== CLOSED_ID && currentStatusId !== ALLOTTED_ID && currentStatusId !== LISTED_ID)
      ) {
        targetStatusId = CLOSED_ID;
        targetStatusCode = 'CLOSED';
        reason = `Current date (${currentDate}) reached close date + 1 (${closeDatePlusOne}).`;
      }
    }
    // Rule 1: If current date >= Open Date and <= Close Date -> OPEN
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

  // 4. Rule 3: Evaluate ALLOTTED IPOs whose listingDate matches/reached currentDate -> LISTED
  const allottedIpos = await Ipo.findAll({
    where: {
      statusId: ALLOTTED_ID,
      listingDate: {
        [Op.lte]: currentDate,
      },
    } as any,
    include: [{ model: LookupDetail, as: 'status' }],
    order: [['listingDate', 'ASC']],
  });

  if (allottedIpos.length === 0) {
    context.log(`No ALLOTTED IPOs requiring listing transition on ${currentDate}.`);
  } else {
    context.log(
      `Found ${allottedIpos.length} ALLOTTED IPO(s) with listingDate <= ${currentDate} to evaluate.`,
    );
  }

  for (const ipo of allottedIpos) {
    if (!ipo.listingDate || ipo.listingDate > currentDate) {
      continue;
    }

    const reason =
      ipo.listingDate === currentDate
        ? `Listing date (${ipo.listingDate}) matches current date (${currentDate}).`
        : `Listing date (${ipo.listingDate}) reached/passed current date (${currentDate}).`;

    context.log(
      `✓ Updating IPO "${ipo.companyName}" (ID: ${ipo.id}): ALLOTTED -> LISTED (${reason})`,
    );

    ipo.statusId = LISTED_ID;
    await ipo.save();

    updates.push({
      ipoId: ipo.id,
      companyName: ipo.companyName,
      previousStatus: 'ALLOTTED',
      newStatus: 'LISTED',
      reason,
    });

    const relatedApps = await IpoApplication.findAll({
      where: { ipoId: ipo.id },
      include: [{ model: LookupDetail, as: 'status' }],
      order: [['id', 'ASC']],
    });

    context.log(
      `Processing ${relatedApps.length} application(s) for IPO "${ipo.companyName}" (ID: ${ipo.id})...`,
    );

    for (const app of relatedApps) {
      const appUpdate = await syncListedIpoApplicationStatus(
        app,
        {
          appListedStatusId: APP_LISTED_ID,
          appClosedStatusId: APP_CLOSED_ID,
          appSettledStatusId: APP_SETTLED_ID,
        },
        context.log,
      );
      if (appUpdate) {
        applicationUpdates.push(appUpdate);
      }
    }
  }

  context.log(
    `Completed status update run: ${updates.length} IPO(s) transitioned, ${applicationUpdates.length} application(s) transitioned.`,
  );

  return {
    success: true,
    currentDate,
    totalEvaluated: ipos.length + allottedIpos.length,
    listedIposEvaluated: allottedIpos.length,
    updatedCount: updates.length,
    updates,
    applicationUpdatesCount: applicationUpdates.length,
    applicationUpdates,
  };
}
