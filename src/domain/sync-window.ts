// Date window for the incremental fetch of BOOKED bank entries.
//
// Pure date math, no database or network access, so it can be unit tested in
// isolation. bank-sync-service.ts is the only caller.

import { format, parseISO, subDays } from 'date-fns';

/**
 * How far behind the last sync a normal sync looks for booked entries.
 *
 * Banks can credit the balance at once but list the entry days later, with a
 * booking date in the past - typically over weekends and public holidays.
 * With a one-day overlap such an entry was never asked for again and was lost
 * for good. Re-fetched entries are dropped by the import dedup.
 */
export const BOOKED_OVERLAP_DAYS = 14;

/**
 * The overlap never reaches further back than this. PSD2 lets banks refuse
 * history older than 90 days once the consent is no longer fresh, and a
 * refused request would fail the whole account sync.
 */
export const MAX_OVERLAP_LOOKBACK_DAYS = 89;

const ISO_DATE = 'yyyy-MM-dd';

/**
 * First booking date (YYYY-MM-DD) to request on an incremental sync.
 *
 * The overlap stops at `floor` (the start date the user chose when linking)
 * and at MAX_OVERLAP_LOOKBACK_DAYS. The day before the last sync is always
 * included, however long ago that was, so a long pause leaves no gap.
 */
export function incrementalBookedFrom(
  lastSyncedAt: string,
  floor: string,
  today: Date,
): string {
  const lastSync = parseISO(lastSyncedAt);
  const dayBefore = format(subDays(lastSync, 1), ISO_DATE);
  const overlapFrom = [
    format(subDays(lastSync, BOOKED_OVERLAP_DAYS), ISO_DATE),
    format(subDays(today, MAX_OVERLAP_LOOKBACK_DAYS), ISO_DATE),
    floor,
  ].reduce((a, b) => (a > b ? a : b));
  return overlapFrom < dayBefore ? overlapFrom : dayBefore;
}
