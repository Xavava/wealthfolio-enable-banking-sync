import type { ActivityDetails, HostAPI } from '@wealthfolio/addon-sdk';
import { addDays, toDateOnly } from './state';

const PAGE_SIZE = 100;
/** Far more than an account gets in the days a note can be pending. */
const MAX_PAGES = 20;

export type ActivitySearchHost = Pick<HostAPI['activities'], 'search'>;

/**
 * Activities of one account, as Wealthfolio has them now, by id. Wealthfolio has no
 * read by id, so it goes through the account from the newest to the oldest and
 * stops once it has them all or is past `from` (YYYY-MM-DD).
 */
export async function findActivities(
  activities: ActivitySearchHost,
  accountId: string,
  ids: ReadonlySet<string>,
  from: string,
): Promise<Map<string, ActivityDetails>> {
  const found = new Map<string, ActivityDetails>();
  // A movement can be stored on the UTC day before its Spanish one.
  const oldest = addDays(from, -1);
  for (let page = 0; page < MAX_PAGES && found.size < ids.size; page++) {
    const response = await activities.search(page, PAGE_SIZE, { accountIds: [accountId] }, '', {
      id: 'date',
      desc: true,
    });
    const rows = response?.data ?? [];
    for (const row of rows) if (ids.has(row.id)) found.set(row.id, row);
    if (rows.length < PAGE_SIZE) break;
    const last = toDateOnly(rows[rows.length - 1].date);
    if (last && last < oldest) break;
  }
  return found;
}

/**
 * Whether an activity still has the note it was imported with, so it can be
 * rewritten with `text`, the bank's note now that it has the name. Nothing else
 * changed (Wealthfolio marks every change), or something did but the note is
 * still the bank's description, which `text` carries after the name. A movement
 * turned into a transfer is left alone: transfers are not waited for, and a linked
 * one shares its note with the other side.
 */
export function canRewriteNote(activity: ActivityDetails, text: string): boolean {
  if (activity.activityType === 'TRANSFER_IN' || activity.activityType === 'TRANSFER_OUT') return false;
  if (activity.isUserModified === false) return true;
  const note = (activity.comment ?? '').trim();
  return note !== '' && text.endsWith(` · ${note}`);
}
