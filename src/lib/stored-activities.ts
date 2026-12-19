import type { ActivityDetails, ActivityUpdate, HostAPI } from '@wealthfolio/addon-sdk';
import { movementDay } from './mapping';
import { addDays, toDateOnly } from './state';

const PAGE_SIZE = 100;
/** Far more than an account gets in the days a name can be pending. */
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

/** Movements imported by this add-on: Wealthfolio knows them by this id if they are read again. */
const OWN_ID = /^addon:enable-banking-sync:(ref|fp):/;

const isOwn = (row: ActivityDetails) => OWN_ID.test(row.sourceRecordId ?? '');

/**
 * Day (YYYY-MM-DD) of the newest activity of an account that this add-on did not
 * import (a CSV, by hand…): starting a first sync the day after does not duplicate
 * it. Null when there is none, or when it came after movements of the add-on:
 * starting there could skip some the bank still has to give.
 */
export async function lastDayFromElsewhere(
  activities: ActivitySearchHost,
  accountId: string,
): Promise<string | null> {
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await activities.search(page, PAGE_SIZE, { accountIds: [accountId] }, '', {
      id: 'date',
      desc: true,
    });
    const rows = response?.data ?? [];
    const index = rows.findIndex((row) => !isOwn(row));
    if (index >= 0) {
      const afterOwn = page === 0 && index === 0 && rows.some(isOwn);
      return afterOwn ? null : movementDay(new Date(rows[index].date).toISOString());
    }
    if (rows.length < PAGE_SIZE) return null;
  }
  return null;
}

/** The fields to send to `activities.update` to leave `text` as the description. */
export type NameChange = Pick<ActivityUpdate, 'description' | 'comment'>;

/**
 * What to change in an activity so that its description is `text`, the bank's
 * text now that it has the name; 'named' when it already is, and 'edited' when
 * the user changed it, so it has to stay.
 *
 * It is still the bank's when nothing changed in the activity (Wealthfolio marks
 * every change), or something did but the text is the one `text` carries after the
 * name. A movement turned into a transfer is treated alike: when a side was
 * imported with a `sourceRecordId`, Wealthfolio leaves the texts and the date of the
 * other as they are.
 *
 * The note is the user's and is not sent, so it stays. Except for a copy of the
 * bank's text: up to 1.15.0 the add-on put it in the note, and Wealthfolio 3.14.0
 * copied it to the description (an activity imported by 1.15.0 into 3.14.0 has it
 * in the note alone). That copy goes, or the old text would be left as a note.
 */
export function nameChange(activity: ActivityDetails, text: string): NameChange | 'named' | 'edited' {
  const description = (activity.description ?? '').trim();
  const note = (activity.comment ?? '').trim();
  const current = description || note;
  if (current === text) return 'named';
  const isBanks = activity.isUserModified === false || (current !== '' && text.endsWith(` · ${current}`));
  if (!isBanks) return 'edited';
  const noteIsCopy = note !== '' && (note === current || note === text);
  return noteIsCopy ? { description: text, comment: null } : { description: text };
}
