import type { ActivityImport, HostAPI } from '@wealthfolio/addon-sdk';
import { pickBalance } from './balance';
import type { EbTransaction } from './eb-types';
import {
  EnableBankingClient,
  EnableBankingError,
  type EnableBankingHost,
  NetworkBlockedError,
  type TransactionsStrategy,
} from './enable-banking-client';
import { mapTransactions, maskIban, movementDay, pendingDate, transactionDate, type TransferLabels } from './mapping';
import { errorToText, msg, type Msg, type Text } from './messages';
import { userPresence } from './presence';
import {
  addDays,
  countRead,
  daysBetween,
  formatIsoDate,
  isExpired,
  isValidStartDate,
  MIN_START_DATE,
  minDate,
  sameBank,
  toDateOnly,
  toIsoDate,
  type AddonConfig,
  type BankConnection,
  type InvalidRowInfo,
  type LinkedAccount,
  type Notice,
  type PendingNote,
  type SyncAccountResult,
  type SyncReport,
} from './state';
import { findActivities, nameChange } from './stored-activities';
import { findOwnTransferPairs, type TransferCandidate } from './transfers';

/** Days re-read before the last sync, to catch movements the bank books late. */
export const OVERLAP_DAYS = 7;

/**
 * How far back a held-back movement (pending or rejected) is retried. Banks
 * rarely give more history to an unattended request, so older ones are dropped
 * with a warning instead of anchoring every later sync.
 */
export const MAX_RETRY_DAYS = 89;

/**
 * Days during which a movement imported without the other party's name gets its
 * description rewritten if the bank sends the name (BBVA has taken up to 12 with card
 * payments). After that it keeps the one it has and the report says so.
 */
export const NAME_WAIT_DAYS = 14;

/**
 * Days after which a name that could not be written is given up, with a warning
 * (e.g. the movement was deleted or moved to another account).
 */
export const NOTE_GIVE_UP_DAYS = 30;

export type SyncHost = Pick<HostAPI, 'network' | 'secrets' | 'activities' | 'accounts'>;

export interface SyncOptions {
  host: SyncHost;
  config: AddonConfig;
  connections: BankConnection[];
  detectInterest?: boolean;
  detectOwnTransfers?: boolean;
  now?: Date;
  onProgress?: (message: Text) => void;
  /** Words for a transfer with no description, in the user's language. */
  transferLabels?: TransferLabels;
}

export interface SyncOutcome {
  report: SyncReport;
  /** What this sync says and the next ones will not repeat, to keep until it is seen. */
  notices: Notice[];
  /** The connections it was given, with what the sync wrote (see `mergeSynced`). */
  connections: BankConnection[];
}

/** Days of history most banks still give once the hour after authorising is over. */
export const USUAL_HISTORY_DAYS = 90;

/**
 * Ask Enable Banking for the longest history the bank keeps on an account's first
 * sync, or when the start is older than the usual 90 days (e.g. after months
 * without syncing). Otherwise ask for the exact range: "longest" may cost extra
 * calls to the bank, which caps unattended reads at about 4 a day.
 */
export function fetchStrategy(account: LinkedAccount, dateFrom: string, today: string): TransactionsStrategy {
  if (!account.lastSyncedDate) return 'longest';
  return dateFrom < addDays(today, -(USUAL_HISTORY_DAYS - 1)) ? 'longest' : 'default';
}

/** Date of a movement for history purposes: its booking date, else the earliest it carries. */
function movementDate(tx: EbTransaction): string | null {
  return transactionDate(tx) ?? pendingDate(tx);
}

/**
 * First date to download: a week before the last sync, or earlier when a
 * pending or rejected movement is waiting, but never before the chosen start.
 */
export function syncStartDate(account: LinkedAccount): string {
  let start = account.lastSyncedDate ? addDays(account.lastSyncedDate, -OVERLAP_DAYS) : account.syncFrom;
  if (account.retryFrom && account.retryFrom < start) start = account.retryFrom;
  return start > account.syncFrom ? start : account.syncFrom;
}

const DUPLICATE_ERROR_FIELD = '_duplicate';

function rowErrors(row: ActivityImport): string[] {
  return Object.entries(row.errors ?? {})
    .filter(([field]) => field !== DUPLICATE_ERROR_FIELD)
    .flatMap(([field, messages]) => messages.map((message) => `${field}: ${message}`));
}

function isDuplicateRow(row: ActivityImport): boolean {
  return Boolean(row.duplicateOfId || row.errors?.[DUPLICATE_ERROR_FIELD]?.length);
}

function isInvalidRow(row: ActivityImport): boolean {
  return !row.isValid || rowErrors(row).length > 0;
}

interface AccountWork {
  account: LinkedAccount;
  result: SyncAccountResult;
  rows: ActivityImport[];
  /** Dates that must be read again next time (pending and rejected movements). */
  holdDates: string[];
  /** Rows that were new after validation and were sent to import. */
  freshRows: number;
  /** Do not mark the account as synced (first sync where the bank returned nothing). */
  keepWindow: boolean;
  /** Movements still without the other party's name in this download. */
  unnamed: Set<string>;
  /** Names still to write (the account's list, updated by this sync). */
  pending: Record<string, PendingNote>;
  /** Pending payments read again and already in Wealthfolio → their text now and activity. */
  seen: Map<string, { text: string; activityId?: string }>;
  /** Movements imported in this sync → the type they were imported with. */
  importedTypes: Map<string, string>;
  /** The balance was read in this sync, after downloading the movements. */
  balanceRead: boolean;
  /** What the next syncs will not repeat (see `Notice`). */
  notices: Msg[];
}

/** Reads from a bank, telling it that the user is there if the add-on can say what it requires. */
interface BankReader {
  read: <T>(request: (headers?: Record<string, string>) => Promise<T>) => Promise<T>;
  /** Whether the last read told the bank so: those do not use up its daily limit. */
  present: () => boolean;
}

function bankReader(client: EnableBankingClient, aspsp: BankConnection['aspsp']): BankReader {
  let headers: Record<string, string> | undefined;
  let asked = false;
  const presence = async () => {
    try {
      const bank = (await client.getAspsps(aspsp.country)).find((b) => sameBank(b, aspsp));
      return bank && userPresence(bank.required_psu_headers).headers;
    } catch {
      return undefined; // Without the list, read as before: within the daily limit.
    }
  };
  return {
    read: async (request) => {
      if (!asked) headers = await presence();
      asked = true;
      if (!headers) return request();
      try {
        return await request(headers);
      } catch (error) {
        if (!(error instanceof EnableBankingError) || !error.code.startsWith('PSU_HEADER_')) throw error;
        headers = undefined; // The bank wants something else.
        return request();
      }
    },
    present: () => headers !== undefined,
  };
}

/** Reads the account's balance and stores it. False when the bank gave none usable. */
async function readBalance(
  client: EnableBankingClient,
  reader: BankReader,
  account: LinkedAccount,
  now: Date,
): Promise<boolean> {
  const balances = await reader.read((headers) => client.getBalances(account.uid, headers));
  const balance = pickBalance(balances, now.toISOString());
  if (!balance) return false;
  account.bankBalance = balance;
  delete account.balanceOutdated;
  return true;
}

/** The saved list, with only the fields this version keeps (earlier ones saved more). */
function keptNotes(saved: Record<string, PendingNote> | undefined): Record<string, PendingNote> {
  return Object.fromEntries(
    Object.entries(saved ?? {}).map(([ref, n]) => [
      ref,
      { date: n.date, currency: n.currency, amount: n.amount },
    ]),
  );
}

function paymentList(notes: PendingNote[]): string {
  const shown = notes.slice(0, 5).map((n) => `${formatIsoDate(n.date)} ${n.amount} ${n.currency}`.trim());
  if (notes.length > shown.length) shown.push('…');
  return shown.join(', ');
}

/**
 * Rewrites the description of movements imported without the other party's name once
 * the bank sends it, within NAME_WAIT_DAYS. Only touches activities the add-on
 * imported itself, and only their text (see `nameChange`): each one is read first, to
 * send the rest as it is now and to leave alone what was changed in Wealthfolio meanwhile.
 */
async function writePendingNotes(host: SyncHost, entry: AccountWork, today: string): Promise<void> {
  const { account, result } = entry;
  const accountId = account.wealthfolioAccountId;
  const isNamed = (ref: string) => entry.seen.has(ref) && !entry.unnamed.has(ref);
  const listed = Object.entries(entry.pending);

  // Read the account once, and only when needed: the activities that get the
  // name, and the type of those still without it (transfers are reported apart),
  // except the ones imported in this sync, whose type is known.
  let reading: ReturnType<typeof findActivities> | undefined;
  const readActivities = (accountId: string) => {
    if (!reading) {
      const ids = listed
        .filter(([ref]) => isNamed(ref))
        .map(([ref]) => entry.seen.get(ref)?.activityId)
        .filter((id) => id !== undefined);
      const refs = listed.map(([ref]) => ref).filter((ref) => !entry.importedTypes.has(ref));
      const from = minDate(listed.map(([, note]) => note.date)) ?? today;
      reading = findActivities(host.activities, accountId, new Set(ids), from, new Set(refs));
    }
    return reading;
  };

  const written: PendingNote[] = [];
  const kept: PendingNote[] = [];
  const withoutName: Array<[string, PendingNote]> = [];
  const givenUp: PendingNote[] = [];
  for (const [ref, note] of listed) {
    const age = daysBetween(note.date, today);
    const seen = entry.seen.get(ref);
    if (!seen || !isNamed(ref)) {
      // Still without the name: wait, or leave the bank's description for good.
      if (age >= NAME_WAIT_DAYS) {
        withoutName.push([ref, note]);
        delete entry.pending[ref];
      }
      continue;
    }
    const { text, activityId } = seen;
    try {
      const activity = activityId && accountId ? (await readActivities(accountId)).byId.get(activityId) : undefined;
      if (!activity) {
        // Wealthfolio did not say which activity it is, or it is no longer in the
        // account: a later sync that reads it again may find it.
        if (age >= NOTE_GIVE_UP_DAYS) {
          givenUp.push(note);
          delete entry.pending[ref];
        }
        continue;
      }
      const change = nameChange(activity, text);
      if (change === 'edited') {
        kept.push(note);
      } else if (change !== 'named') {
        await host.activities.update({
          id: activity.id,
          accountId: activity.accountId,
          activityType: activity.activityType,
          activityDate: activity.date,
          currency: activity.currency,
          ...change,
        });
        written.push(note);
      }
      delete entry.pending[ref];
    } catch (error) {
      if (age >= NOTE_GIVE_UP_DAYS) {
        givenUp.push(note);
        delete entry.pending[ref];
      } else {
        result.notes!.push(
          msg('sync.noteUpdateFailed', {
            paymentDate: note.date,
            amount: `${note.amount} ${note.currency}`.trim(),
            detail: errorToText(error),
          }),
        );
      }
    }
  }
  // Transfers between your accounts (as they are now in Wealthfolio) are reported
  // apart from the rest. If the account cannot be read, they count as the rest.
  const waiting = Object.keys(entry.pending);
  const reported = [...waiting, ...withoutName.map(([ref]) => ref)];
  const stored =
    accountId && reported.some((ref) => !entry.importedTypes.has(ref))
      ? await readActivities(accountId).catch(() => undefined)
      : undefined;
  const isTransfer = (ref: string) => {
    const type = entry.importedTypes.get(ref) ?? stored?.byRef.get(ref)?.activityType;
    return type === 'TRANSFER_IN' || type === 'TRANSFER_OUT';
  };
  const movesWithoutName = withoutName.filter(([ref]) => !isTransfer(ref)).map(([, note]) => note);
  const transfersWithoutName = withoutName.filter(([ref]) => isTransfer(ref)).map(([, note]) => note);
  const transfersWaiting = waiting.filter(isTransfer).length;
  const movesWaiting = waiting.length - transfersWaiting;

  result.notesWritten = written.length;
  result.notesWithoutName = withoutName.length;
  result.transfersWithoutName = transfersWithoutName.length;
  result.notesWaiting = waiting.length;
  result.transfersWaiting = transfersWaiting;
  if (written.length > 0) result.notes!.push(msg('sync.notesWrittenNote', { n: written.length }));
  if (kept.length > 0) {
    entry.notices.push(msg('sync.notesKeptNote', { n: kept.length, list: paymentList(kept) }));
  }
  if (movesWithoutName.length > 0) {
    entry.notices.push(
      msg('sync.notesWithoutNameNote', {
        n: movesWithoutName.length,
        days: NAME_WAIT_DAYS,
        list: paymentList(movesWithoutName),
      }),
    );
  }
  if (transfersWithoutName.length > 0) {
    entry.notices.push(
      msg('sync.notesWithoutNameTransfersNote', {
        n: transfersWithoutName.length,
        days: NAME_WAIT_DAYS,
        list: paymentList(transfersWithoutName),
      }),
    );
  }
  if (givenUp.length > 0) {
    entry.notices.push(msg('sync.notesGivenUpNote', { n: givenUp.length, list: paymentList(givenUp) }));
  }
  if (movesWaiting > 0 && transfersWaiting > 0) {
    result.notes!.push(
      msg('sync.notesWaitingBothNote', { n: movesWaiting, transfers: transfersWaiting, days: NAME_WAIT_DAYS }),
    );
  } else if (movesWaiting > 0) {
    result.notes!.push(msg('sync.notesWaitingNote', { n: movesWaiting, days: NAME_WAIT_DAYS }));
  } else if (transfersWaiting > 0) {
    result.notes!.push(msg('sync.notesWaitingTransfersNote', { n: transfersWaiting, days: NAME_WAIT_DAYS }));
  }
}

interface FreshRow {
  row: ActivityImport;
  original: ActivityImport;
  work: AccountWork;
}

export async function runSync(options: SyncOptions): Promise<SyncOutcome> {
  const { host, config, onProgress } = options;
  const now = options.now ?? new Date();
  const today = toIsoDate(now);
  const startedAt = now.toISOString();
  const connections: BankConnection[] = structuredClone(options.connections);
  const client = new EnableBankingClient(host, config.applicationId);
  const detectOwnTransfers = options.detectOwnTransfers ?? true;

  const accountTypes = new Map<string, string>();
  const accountNames = new Map<string, string>();
  try {
    for (const account of await host.accounts.getAll()) {
      accountTypes.set(account.id, account.accountType);
      accountNames.set(account.id, account.name);
    }
  } catch {
    // Types pair credit card transfers and names label the report: both optional.
  }

  const syncedIbans = new Set(
    connections.flatMap((c) =>
      c.accounts.filter((a) => a.wealthfolioAccountId && a.iban).map((a) => a.iban as string),
    ),
  );

  const results: SyncAccountResult[] = [];
  const work: AccountWork[] = [];
  let networkBlocked = false;

  // 1. Download booked movements (and the balance) of every mapped account.
  for (const connection of connections) {
    const bank = connection.aspsp.name;
    const reader = bankReader(client, connection.aspsp);
    for (const account of connection.accounts) {
      if (!account.wealthfolioAccountId) continue;
      // Banks often name every account after its holder, so the report shows the
      // Wealthfolio account and the masked IBAN to tell them apart.
      const wealthfolioAccount = accountNames.get(account.wealthfolioAccountId);
      const result: SyncAccountResult = {
        key: account.key,
        bank,
        account: account.name,
        wealthfolioAccount,
        iban: account.iban ? maskIban(account.iban) : undefined,
        status: 'ok',
        fetched: 0,
        imported: 0,
        duplicates: 0,
        invalid: 0,
        pending: 0,
        ownTransfers: 0,
        notes: [],
      };
      results.push(result);

      if (isExpired(connection, now)) {
        result.status = 'reconnect';
        result.message = msg('sync.consentExpired');
        continue;
      }

      const dateFrom = syncStartDate(account);
      result.dateFrom = dateFrom;

      // First sync into this Wealthfolio account: the user must choose the start date.
      // Wealthfolio only recognises a movement already imported from a CSV when every
      // value matches, text included, so an overlapping start would duplicate it.
      if (!account.lastSyncedDate && !account.syncFromConfirmed) {
        result.status = 'blocked';
        result.message = msg('sync.chooseStartDate');
        continue;
      }
      if (!account.lastSyncedDate && !isValidStartDate(account.syncFrom, today)) {
        result.status = 'blocked';
        result.message = msg('sync.invalidStartDate', { startDate: account.syncFrom, minDate: MIN_START_DATE });
        continue;
      }

      if (dateFrom > today) {
        result.message = msg('sync.futureStart');
        continue;
      }

      // Once a request gets no answer, the rest get none either: don't repeat it.
      if (networkBlocked) {
        result.status = 'error';
        result.message = msg('sync.skippedNetwork');
        continue;
      }

      const strategy = fetchStrategy(account, dateFrom, today);
      onProgress?.(
        msg('sync.progressDownload', { bank, account: wealthfolioAccount ?? account.name, fromDate: dateFrom }),
      );
      let keepWindow = false;
      try {
        const transactions = await reader.read((headers) =>
          client.getAllTransactions(account.uid, dateFrom, today, { strategy, headers }),
        );
        countRead(account, today, reader.present());
        result.fetched = transactions.length;

        if (strategy === 'longest') {
          const earliest = minDate(transactions.map(movementDate));
          account.history = { requestedFrom: dateFrom, earliest, checkedAt: now.toISOString() };
          if (!earliest) {
            // BBVA answers "nothing" rather than an error when it does not keep the
            // history asked for. Marking the account as synced would skip that history
            // for good, so leave it as it was.
            keepWindow = !account.lastSyncedDate;
            result.status = keepWindow ? 'blocked' : result.status;
            result.message = msg(keepWindow ? 'sync.noMovementsFirstSync' : 'sync.noMovements', {
              fromDate: dateFrom,
            });
          } else if (earliest > dateFrom) {
            result.notes!.push(msg('sync.historyPartial', { earliestDate: earliest, fromDate: dateFrom }));
          } else {
            result.notes!.push(msg('sync.historyFull', { earliestDate: earliest }));
          }
        }
        const mapped = await mapTransactions(transactions, {
          wealthfolioAccountId: account.wealthfolioAccountId,
          accountIban: account.iban,
          syncedIbans,
          bankName: bank,
          detectInterest: options.detectInterest ?? true,
          transferLabels: options.transferLabels,
          findUnnamed: true,
        });
        const pending = mapped.skipped.filter((s) => s.reason === 'pending');
        result.pending = pending.length;
        const holdDates = pending.map((s) => pendingDate(s.tx) ?? dateFrom);
        const entry: AccountWork = {
          account,
          result,
          rows: mapped.rows,
          holdDates,
          freshRows: 0,
          keepWindow,
          unnamed: mapped.unnamed,
          // A new start (another Wealthfolio account) starts without pending notes.
          pending: account.lastSyncedDate ? keptNotes(account.pendingNotes) : {},
          seen: new Map(),
          importedTypes: new Map(),
          balanceRead: false,
          notices: [],
        };
        work.push(entry);

        // The balance is informative: read it on the first sync of the day (PSD2 caps
        // unattended reads). Later syncs that import movements mark it as out of date,
        // and the user decides whether to spend a read on it.
        if (!account.bankBalance || toDateOnly(account.bankBalance.fetchedAt) !== today) {
          try {
            entry.balanceRead = await readBalance(client, reader, account, now);
          } catch (error) {
            result.notes!.push(msg('sync.balanceFailed', { detail: errorToText(error) }));
          }
        }
      } catch (error) {
        if (error instanceof NetworkBlockedError) networkBlocked = true;
        result.status =
          error instanceof EnableBankingError && error.needsReconnect ? 'reconnect' : 'error';
        result.message = errorToText(error);
        continue;
      }
    }
  }

  // 2. Validate everything with Wealthfolio and keep the valid, new rows.
  const allRows: ActivityImport[] = [];
  const owners: AccountWork[] = [];
  for (const entry of work) {
    for (const row of entry.rows) {
      allRows.push({ ...row, lineNumber: allRows.length + 1 });
      owners.push(entry);
    }
  }

  const invalidRows: InvalidRowInfo[] = [];
  const recordInvalid = (entry: AccountWork, original: ActivityImport, errors: Text[]) => {
    entry.result.invalid += 1;
    const date = movementDay(String(original.date ?? ''));
    if (date) entry.holdDates.push(date);
    invalidRows.push({
      account: `${entry.result.bank} · ${entry.result.wealthfolioAccount ?? entry.result.account}`,
      date,
      amount: `${original.activityType} ${original.amount ?? ''} ${original.currency ?? ''}`.trim(),
      comment: original.description ?? '',
      errors: errors.length > 0 ? errors : [msg('sync.invalidRow')],
    });
  };

  let importError: Text | undefined;
  let importSucceeded = true;
  let validationFailed = false;
  let ownTransfers = 0;

  if (allRows.length > 0) {
    onProgress?.(msg('sync.progressValidate', { n: allRows.length }));
    // A rejected call (not a rejected row) must not abort the sync: report it, keep
    // the balances read so far and leave every window where it was.
    const checked = await host.activities.checkImport(allRows).catch((error: unknown) => {
      validationFailed = true;
      importSucceeded = false;
      importError = msg('sync.validateFailed', { detail: errorToText(error) });
      return [] as ActivityImport[];
    });
    const fresh: FreshRow[] = [];

    checked.forEach((row, index) => {
      const line = row.lineNumber ?? index + 1;
      const owner = owners[line - 1] ?? owners[index];
      const original = allRows[line - 1] ?? row;
      if (isInvalidRow(row)) recordInvalid(owner, original, rowErrors(row));
      else if (isDuplicateRow(row)) {
        owner.result.duplicates += 1;
        // A payment whose name is pending: Wealthfolio says which activity it is.
        const ref = original.sourceRecordId ?? '';
        if (owner.pending[ref]) {
          owner.seen.set(ref, { text: original.description ?? '', activityId: row.duplicateOfId || undefined });
        }
      } else fresh.push({ row, original, work: owner });
    });

    // 2b. Withdrawal + deposit between two of your accounts without an IBAN → transfer.
    if (detectOwnTransfers && fresh.length > 1) {
      const candidates: TransferCandidate[] = fresh.map((f, key) => {
        const date = String(f.original.date ?? '');
        return {
          key,
          accountId: f.original.accountId,
          activityType: f.original.activityType,
          date: movementDay(date),
          // A bare day has no time of its own (see referenceTime).
          ...(date.length > 10 ? { moment: date } : {}),
          amount: String(f.original.amount ?? ''),
          currency: f.original.currency ?? '',
          description: f.original.description,
        };
      });
      for (const [outKey, inKey] of findOwnTransferPairs(candidates, { accountTypes })) {
        for (const [key, type] of [
          [outKey, 'TRANSFER_OUT'],
          [inKey, 'TRANSFER_IN'],
        ] as const) {
          const f = fresh[key];
          f.row = {
            ...f.row,
            activityType: type,
            isExternal: false,
            metadata: { ...(f.row.metadata ?? f.original.metadata ?? {}), ownTransferMatch: 'amount-date' },
          };
          f.work.result.ownTransfers = (f.work.result.ownTransfers ?? 0) + 1;
        }
        ownTransfers += 1;
      }
    }

    for (const f of fresh) f.work.freshRows += 1;

    // 3. Import the new rows.
    if (fresh.length > 0) {
      onProgress?.(msg('sync.progressImport', { n: fresh.length }));
      try {
        const result = await host.activities.import(fresh.map((f) => f.row));
        if (result.summary.success) {
          const byLine = new Map<number, ActivityImport>();
          for (const row of result.activities ?? []) {
            if (row.lineNumber !== undefined) byLine.set(row.lineNumber, row);
          }
          fresh.forEach((f, index) => {
            const outcome =
              (f.row.lineNumber !== undefined ? byLine.get(f.row.lineNumber) : undefined) ??
              result.activities?.[index];
            if (outcome && isDuplicateRow(outcome)) f.work.result.duplicates += 1;
            else if (outcome && isInvalidRow(outcome)) recordInvalid(f.work, f.original, rowErrors(outcome));
            else {
              f.work.result.imported += 1;
              const ref = f.original.sourceRecordId ?? '';
              f.work.importedTypes.set(ref, f.row.activityType);
              const date = movementDay(String(f.row.date ?? ''));
              // Transfers wait too: a transfer read minutes after it was made can come
              // without the other party's name. Round-ups never get one and are reported
              // when the time is over, like the rest.
              if (f.work.unnamed.has(ref) && date >= addDays(today, -(NAME_WAIT_DAYS - 1))) {
                f.work.pending[ref] = {
                  date,
                  currency: f.row.currency ?? '',
                  amount: String(f.row.amount ?? ''),
                };
              } else {
                delete f.work.pending[ref];
              }
            }
          });
        } else {
          importSucceeded = false;
          const firstErrors = (result.activities ?? []).flatMap(rowErrors).slice(0, 3);
          importError = firstErrors.length
            ? msg('sync.importRejectedDetail', { detail: firstErrors.join('; ') })
            : msg('sync.importRejected');
        }
      } catch (error) {
        importSucceeded = false;
        importError = msg('sync.importFailed', { detail: errorToText(error) });
      }
    }
  }

  // 4. Advance the window only for accounts whose movements were stored, and keep
  //    the date of anything held back so the next sync reads it again.
  const oldestRetry = addDays(today, -MAX_RETRY_DAYS);
  for (const entry of work) {
    const { account, result } = entry;
    // Movements imported after the bank gave its balance: the balance no longer includes them.
    if (result.imported > 0 && !entry.balanceRead && account.bankBalance) account.balanceOutdated = true;
    if (!importSucceeded && (entry.freshRows > 0 || (validationFailed && entry.rows.length > 0))) {
      result.status = 'error';
      result.message = importError;
      continue;
    }
    if (entry.keepWindow) continue;
    account.lastSyncedDate = today;
    account.lastSyncedAt = new Date().toISOString();

    await writePendingNotes(host, entry, today);
    if (Object.keys(entry.pending).length > 0) account.pendingNotes = entry.pending;
    else delete account.pendingNotes;

    // Read again what is pending, rejected or may still get the shop's name.
    const noteDates = Object.values(entry.pending).map((note) => note.date);
    const hold = minDate([...entry.holdDates, ...noteDates]);
    if (!hold) {
      delete account.retryFrom;
    } else if (hold < oldestRetry) {
      account.retryFrom = oldestRetry;
      entry.notices.push(msg('sync.heldTooOld', { holdDate: hold, days: MAX_RETRY_DAYS }));
    } else {
      account.retryFrom = hold;
    }

    if (result.pending) {
      result.notes!.push(msg('sync.pendingNote', { n: result.pending }));
    }
    if (result.invalid > 0) {
      result.notes!.push(msg('sync.rejectedNote', { n: result.invalid }));
    }
    if (result.ownTransfers) {
      result.notes!.push(msg('sync.ownTransfersNote', { n: result.ownTransfers }));
    }
  }

  for (const result of results) if (result.notes?.length === 0) delete result.notes;

  const report: SyncReport = {
    startedAt,
    finishedAt: new Date().toISOString(),
    imported: results.reduce((sum, r) => sum + r.imported, 0),
    duplicates: results.reduce((sum, r) => sum + r.duplicates, 0),
    invalid: results.reduce((sum, r) => sum + r.invalid, 0),
    ownTransfers,
    accounts: results,
    invalidRows,
    importError,
  };
  const notices = work.flatMap(({ account, result, notices }) =>
    notices.map((text, index) => ({
      id: `${startedAt}/${account.key}/${index}`,
      at: startedAt,
      account: result.wealthfolioAccount ?? result.account,
      text,
    })),
  );
  return { report, notices, connections };
}

export interface BalanceRefreshOutcome {
  /** The connections it was given, with the new balances (see `mergeSynced`). */
  connections: BankConnection[];
  /** Accounts whose balance was read. */
  updated: number;
  /** Accounts whose balance could not be read, by key. */
  failures: { key: string; error: Text }[];
}

/**
 * Reads again, one request each, the balance of the given accounts: those where a
 * sync imported movements after the bank gave the balance. Nothing else changes.
 */
export async function refreshBalances(options: {
  host: EnableBankingHost;
  config: AddonConfig;
  connections: BankConnection[];
  keys: readonly string[];
  now?: Date;
}): Promise<BalanceRefreshOutcome> {
  const now = options.now ?? new Date();
  const connections: BankConnection[] = structuredClone(options.connections);
  const client = new EnableBankingClient(options.host, options.config.applicationId);
  const wanted = new Set(options.keys);
  const failures: { key: string; error: Text }[] = [];
  let updated = 0;

  banks: for (const connection of connections) {
    const reader = bankReader(client, connection.aspsp);
    for (const account of connection.accounts) {
      if (!wanted.has(account.key) || !account.wealthfolioAccountId) continue;
      if (isExpired(connection, now)) {
        failures.push({ key: account.key, error: msg('sync.consentExpired') });
        continue;
      }
      try {
        if (await readBalance(client, reader, account, now)) updated += 1;
        else failures.push({ key: account.key, error: msg('sync.balanceMissing') });
      } catch (error) {
        failures.push({ key: account.key, error: errorToText(error) });
        // Once a request gets no answer, the rest get none either.
        if (error instanceof NetworkBlockedError) break banks;
      }
    }
  }
  return { connections, updated, failures };
}
