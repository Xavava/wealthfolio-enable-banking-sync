import type { ActivityDetails, HostAPI } from '@wealthfolio/addon-sdk';
import { addDays, toDateOnly } from './state';

const PAGE_SIZE = 100;
/** Far more than an account gets in the days a note can be pending. */
const MAX_PAGES = 20;

export type ActivitySearchHost = Pick<HostAPI['activities'], 'search'>;

export interface FoundActivities {
  /** By activity id. */
  byId: Map<string, ActivityDetails>;
  /** By the add-on's own id for the movement (`ref:…` or `fp:…`, its sourceRecordId). */
  byRef: Map<string, ActivityDetails>;
}

/** Wealthfolio stores an add-on's sourceRecordId as `addon:<add-on id>:<the id it sent>`. */
function addonRef(sourceRecordId: string | undefined): string | undefined {
  return sourceRecordId?.replace(/^addon:[^:]+:/, '');
}

/**
 * Activities of one account, as Wealthfolio has them now, by id and by the add-on's
 * id for the movement. Wealthfolio has no read by id, so it goes through the
 * account from the newest to the oldest and stops once it has them all or is past
 * `from` (YYYY-MM-DD).
 */
export async function findActivities(
  activities: ActivitySearchHost,
  accountId: string,
  ids: ReadonlySet<string>,
  from: string,
  refs: ReadonlySet<string> = new Set(),
): Promise<FoundActivities> {
  const found: FoundActivities = { byId: new Map(), byRef: new Map() };
  const done = () => found.byId.size >= ids.size && found.byRef.size >= refs.size;
  // A movement can be stored on the UTC day before its Spanish one.
  const oldest = addDays(from, -1);
  for (let page = 0; page < MAX_PAGES && !done(); page++) {
    const response = await activities.search(page, PAGE_SIZE, { accountIds: [accountId] }, '', {
      id: 'date',
      desc: true,
    });
    const rows = response?.data ?? [];
    for (const row of rows) {
      if (ids.has(row.id)) found.byId.set(row.id, row);
      const ref = addonRef(row.sourceRecordId);
      if (ref && refs.has(ref)) found.byRef.set(ref, row);
    }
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
 * turned into a transfer is treated alike: when a side was imported with a
 * `sourceRecordId`, Wealthfolio leaves the note and the date of the other as they are.
 */
export function canRewriteNote(activity: ActivityDetails, text: string): boolean {
  if (activity.isUserModified === false) return true;
  const note = (activity.comment ?? '').trim();
  return note !== '' && text.endsWith(` · ${note}`);
}
