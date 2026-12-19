import { generateKeyPairSync } from 'node:crypto';
import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import { EnableBankingClient, NetworkBlockedError, PRIVATE_KEY_SECRET } from '../src/lib/enable-banking-client';
import { connectionName, startBankAuthorization } from '../src/lib/connect';
import { mapTransactions } from '../src/lib/mapping';
import { mergeSynced, readsToday, type BankConnection, type LinkedAccount, type Notice } from '../src/lib/state';
import { lastDayFromElsewhere } from '../src/lib/stored-activities';
import { NAME_WAIT_DAYS, refreshBalances, runSync } from '../src/lib/sync';
import {
  APP_ID,
  IBAN_CHECKING,
  IBAN_SAVINGS,
  book,
  config,
  connect,
  createHarness,
  mapAll,
  type Harness,
} from './harness';
import { errorEs, textEs } from './i18n';

let h: Harness;

/** What a sync asks to keep until the user closes it, in Spanish. */
const noticesEs = (outcome: { notices: Notice[] }) => outcome.notices.map((notice) => textEs(notice.text));

beforeEach(() => {
  h = createHarness();
});

describe('end-to-end sync against a fake Enable Banking API', () => {
  it('labels each report row with its Wealthfolio account and masked IBAN', async () => {
    const { connections: connected } = await connect(h.host);
    const progress: string[] = [];
    const { report } = await runSync({
      host: h.host,
      config,
      connections: mapAll(connected),
      now: new Date('2026-11-20T10:00:00'),
      onProgress: (text) => progress.push(textEs(text)),
    });
    expect(report.accounts.map((a) => [a.key, a.wealthfolioAccount, a.iban, a.account])).toEqual([
      ['hash-checking', 'wf-checking', 'ES91 •••• 1332', 'Cuenta Nómina'],
      ['hash-savings', 'wf-savings', 'ES79 •••• 6789', 'Cuenta Ahorro'],
    ]);
    expect(progress.some((p) => p.includes('Banco Test · wf-checking'))).toBe(true);
    // The full IBAN never goes into the stored report.
    expect(JSON.stringify(report)).not.toContain(IBAN_CHECKING);
  });

  it('connects, imports new movements once and skips them on the next sync', async () => {
    const { connections: connected } = await connect(h.host);
    expect(connected[0].accounts.map((a) => [a.uid, a.iban])).toEqual([
      ['checking-1', IBAN_CHECKING],
      ['savings-1', 'ES7921000813610123456789'],
    ]);

    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.imported).toBe(5); // 3 booked checking + 2 savings; the pending one waits
    expect(first.report.accounts.map((a) => [a.account, a.status, a.fetched, a.imported, a.pending])).toEqual([
      ['Cuenta Nómina', 'ok', 4, 3, 1],
      ['Cuenta Ahorro', 'ok', 2, 2, 0],
    ]);
    expect(first.report.accounts[0].notes?.map(textEs).join(' ')).toMatch(/pendiente/);
    expect(h.activities.stored.map((r) => `${r.accountId}:${r.activityType}`)).toEqual([
      'wf-checking:WITHDRAWAL',
      'wf-checking:TRANSFER_OUT',
      'wf-checking:DEPOSIT',
      'wf-savings:TRANSFER_IN',
      'wf-savings:INTEREST',
    ]);
    // First sync: the longest history from the chosen date (date_to is ignored there).
    const firstQuery = h.bank.transactionRequests()[0].query;
    expect(firstQuery.get('date_from')).toBe('2026-08-01');
    expect(firstQuery.get('strategy')).toBe('longest');
    expect(firstQuery.get('date_to')).toBeNull();
    expect(first.connections[0].accounts[0].lastSyncedDate).toBe('2026-11-20');

    h.bank.requests = [];
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T09:00:00') });
    expect(second.report.imported).toBe(0);
    expect(second.report.duplicates).toBe(5);
    expect(h.activities.stored).toHaveLength(5);
    // Later syncs ask for the exact range. The pending movement (booking date
    // 2026-11-10) is read again; otherwise a week back.
    const checkingQuery = h.bank.transactionRequests('checking')[0].query;
    expect(checkingQuery.get('date_from')).toBe('2026-11-10');
    expect(checkingQuery.get('date_to')).toBe('2026-11-21');
    expect(checkingQuery.get('strategy')).toBeNull();
    // The interest (2026-11-10) came without a payer's name: it waits for it, so its
    // date is read again instead of only a week back.
    expect(h.bank.transactionRequests('savings')[0].query.get('date_from')).toBe('2026-11-10');
  });

  it('keeps account mappings and history when the bank is reconnected', async () => {
    const { connections: connected } = await connect(h.host);
    const synced = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    const { connections: renewed, replaced } = await connect(h.host, synced.connections);
    expect(replaced?.sessionId).toBe('session-1');
    expect(renewed).toHaveLength(1);
    expect(renewed[0].sessionId).toBe('session-2');
    expect(renewed[0].accounts.map((a) => [a.uid, a.wealthfolioAccountId, a.lastSyncedDate])).toEqual([
      ['checking-2', 'wf-checking', '2026-11-20'],
      ['savings-2', 'wf-savings', '2026-11-20'],
    ]);
  });

  it('flags expired consents without calling the bank', async () => {
    const { connections: connected } = await connect(h.host);
    const expired = mapAll(connected).map((c) => ({ ...c, validUntil: '2026-01-01T00:00:00Z' }));
    h.bank.requests = [];
    const { report } = await runSync({ host: h.host, config, connections: expired, now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts.every((a) => a.status === 'reconnect')).toBe(true);
    expect(h.bank.requests).toHaveLength(0);
  });

  it('counts the reads of movements the bank accepted, per local day', async () => {
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T00:05:00') });
    // Two pages of the checking account are still one read.
    expect(first.connections[0].accounts.map((a) => a.reads)).toEqual([
      { date: '2026-11-20', count: 1 },
      { date: '2026-11-20', count: 1 },
    ]);
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-20T23:55:00') });
    expect(readsToday(second.connections[0].accounts, '2026-11-20')).toBe(2);
    expect(readsToday(second.connections[0].accounts, '2026-11-21')).toBe(0);

    // A read the bank refuses is not counted.
    h.bank.rateLimited = true;
    const refused = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-20T23:58:00') });
    expect(refused.report.accounts.map((a) => a.status)).toEqual(['error', 'error']);
    expect(readsToday(refused.connections[0].accounts, '2026-11-20')).toBe(2);

    // A new day starts from zero.
    h.bank.rateLimited = false;
    const next = await runSync({ host: h.host, config, connections: refused.connections, now: new Date('2026-11-21T00:01:00') });
    expect(next.connections[0].accounts[0].reads).toEqual({ date: '2026-11-21', count: 1 });
  });

  it('does not advance the sync window when Wealthfolio rejects the import', async () => {
    const { connections: connected } = await connect(h.host);
    h.activities.failImport = true;
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(textEs(report.importError)).toMatch(/boom/);
    expect(report.accounts.every((a) => a.status === 'error')).toBe(true);
    expect(connections[0].accounts.every((a) => !a.lastSyncedDate)).toBe(true);
  });

  it('sends rows Wealthfolio can read: cash movements carry an empty symbol', async () => {
    const { connections: connected } = await connect(h.host);
    await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(h.activities.stored.length).toBeGreaterThan(0);
    expect(h.activities.stored.every((r) => r.symbol === '')).toBe(true);
  });

  it('reports a rejected validation call instead of failing the whole sync', async () => {
    const { connections: connected } = await connect(h.host);
    h.activities.failCheckCall = true;
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(textEs(report.importError)).toBe('Wealthfolio no pudo validar los movimientos: No se pudo completar la operación. [internal]');
    expect(report.accounts.map((a) => a.status)).toEqual(['error', 'error']);
    expect(report.imported).toBe(0);
    // Nothing advances, so the next sync reads the same movements again…
    expect(connections[0].accounts.every((a) => !a.lastSyncedDate)).toBe(true);
    // …but what was read from the bank is kept.
    expect(connections[0].accounts[0].bankBalance?.amount).toBe('1480.00');
  });

  it('reports a clear error when the private key does not match the application', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    h.secrets.set(PRIVATE_KEY_SECRET, other.export({ type: 'pkcs8', format: 'pem' }).toString());
    const error = await new EnableBankingClient(h.host, APP_ID).getApplication().catch((e: unknown) => e);
    expect(errorEs(error)).toMatch(/clave privada.*Invalid JWT/s);
  });
});

describe('movements are never lost', () => {
  it('re-reads a movement Wealthfolio rejected until it is imported, even weeks later', async () => {
    // With names, so none waits for one (that would also hold the window).
    h.bank.transactions.checking = [
      book({ entry_reference: 'OLD', booking_date: '2026-10-01', creditor: { name: 'SHOP' }, transaction_amount: { amount: '13.00', currency: 'EUR' } }),
      book({ entry_reference: 'NEW', booking_date: '2026-11-19', creditor: { name: 'SHOP' } }),
    ];
    h.bank.transactions.savings = [];
    h.activities.rejectInCheck = (row) => row.amount === '13.00';
    const { connections: connected } = await connect(h.host);

    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.invalid).toBe(1);
    expect(first.report.invalidRows[0]).toMatchObject({ date: '2026-10-01', errors: ['amount: rechazado'] });
    const checking = first.connections[0].accounts[0];
    expect(checking.lastSyncedDate).toBe('2026-11-20');
    expect(checking.retryFrom).toBe('2026-10-01');
    expect(first.report.accounts[0].notes?.map(textEs).join(' ')).toMatch(/rechazado.*volverán a intentar/);

    // A week of overlap would start on 2026-11-14 and lose it; the hold keeps it.
    h.bank.requests = [];
    h.activities.rejectInCheck = () => false;
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T10:00:00') });
    expect(h.bank.transactionRequests('checking')[0].query.get('date_from')).toBe('2026-10-01');
    expect(second.report.imported).toBe(1);
    expect(second.connections[0].accounts[0].retryFrom).toBeUndefined();

    h.bank.requests = [];
    await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-22T10:00:00') });
    expect(h.bank.transactionRequests('checking')[0].query.get('date_from')).toBe('2026-11-14');
  });

  it('holds rows the import itself skipped as invalid', async () => {
    h.bank.transactions.checking = [book({ entry_reference: 'X', booking_date: '2026-10-05' })];
    h.bank.transactions.savings = [];
    h.activities.rejectInImport = () => true;
    const { connections: connected } = await connect(h.host);
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(report.imported).toBe(0);
    expect(report.invalid).toBe(1);
    expect(report.invalidRows[0].errors).toEqual(['date: fuera de rango']);
    expect(connections[0].accounts[0].retryFrom).toBe('2026-10-05');
  });

  it('keeps reading from a pending movement until the bank books it, however late', async () => {
    h.bank.transactions.checking = [
      book({ entry_reference: 'P', status: 'PDNG', booking_date: null, transaction_date: '2026-10-20', transaction_amount: { amount: '42.00', currency: 'EUR' } }),
    ];
    h.bank.transactions.savings = [];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.imported).toBe(0);
    expect(first.connections[0].accounts[0].retryFrom).toBe('2026-10-20');

    // Booked a month later than it happened.
    h.bank.transactions.checking = [
      book({ entry_reference: 'P', booking_date: '2026-11-21', transaction_date: '2026-10-20', creditor: { name: 'SHOP' }, transaction_amount: { amount: '42.00', currency: 'EUR' } }),
    ];
    h.bank.requests = [];
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-29T10:00:00') });
    expect(h.bank.transactionRequests('checking')[0].query.get('date_from')).toBe('2026-10-20');
    expect(second.report.imported).toBe(1);
    expect(second.connections[0].accounts[0].retryFrom).toBeUndefined();
  });

  it('stops retrying movements older than the history banks give, with a warning', async () => {
    h.bank.transactions.checking = [book({ entry_reference: 'ANCIENT', booking_date: '2026-06-01' })];
    h.bank.transactions.savings = [];
    h.activities.rejectInCheck = () => true;
    const { connections: connected } = await connect(h.host, [], '2026-05-01');
    const { notices, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(connections[0].accounts[0].retryFrom).toBe('2026-08-23'); // today - 89 days
    expect(noticesEs({ notices }).join(' ')).toMatch(/01\/06\/2026.*ya no se volverán a consultar/);
  });
});

describe('first sync needs a start date chosen by the user', () => {
  it('does not sync an account until its start date is chosen, without calling the bank', async () => {
    const { connections: connected } = await connect(h.host);
    const mapped = mapAll(connected);
    mapped[0].accounts[0].syncFromConfirmed = false; // checking: date not chosen yet
    h.bank.requests = [];
    const { report, connections } = await runSync({ host: h.host, config, connections: mapped, now: new Date('2026-11-20T10:00:00') });

    expect(report.accounts[0]).toMatchObject({ account: 'Cuenta Nómina', status: 'blocked' });
    expect(textEs(report.accounts[0].message)).toMatch(/Elige.*desde qué fecha.*CSV/);
    expect(h.bank.transactionRequests('checking')).toHaveLength(0);
    expect(connections[0].accounts[0].lastSyncedDate).toBeUndefined();
    // The other account is unaffected.
    expect(report.accounts[1].status).toBe('ok');
  });

  it('does not sync with an impossible start date (e.g. year 0026 from a typing slip) or a future one', async () => {
    const { connections: connected } = await connect(h.host);
    const mapped = mapAll(connected);
    mapped[0].accounts[0].syncFrom = '0026-01-01';
    mapped[0].accounts[1].syncFrom = '2026-12-01';
    h.bank.requests = [];
    const { report } = await runSync({ host: h.host, config, connections: mapped, now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts.map((a) => a.status)).toEqual(['blocked', 'blocked']);
    expect(textEs(report.accounts[0].message)).toMatch(/01\/01\/0026.*no es válida/);
    expect(h.bank.transactionRequests()).toHaveLength(0);
  });

  it('keeps syncing accounts that already synced, even without the flag (earlier versions)', async () => {
    const { connections: connected } = await connect(h.host);
    const mapped = mapAll(connected, { confirmDate: false }).map((c) => ({
      ...c,
      accounts: c.accounts.map((a) => ({ ...a, lastSyncedDate: '2026-11-15' })),
    }));
    const { report } = await runSync({ host: h.host, config, connections: mapped, now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
  });

  it('does not read the movements in Wealthfolio when there is no name to write', async () => {
    const { connections: connected } = await connect(h.host);
    const { report } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
    expect(h.activities.searches).toEqual([]);
  });

  it('does not duplicate its own movements after a reinstall (matched by ID)', async () => {
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.imported).toBe(5);
    // Mappings lost (e.g. add-on reinstalled) and the same start date chosen again.
    const { connections: again } = await connect(h.host);
    const second = await runSync({ host: h.host, config, connections: mapAll(again), now: new Date('2026-11-21T10:00:00') });
    expect(second.report.imported).toBe(0);
    expect(second.report.duplicates).toBe(5);
  });
});

describe('how much history the bank gives', () => {
  beforeEach(() => {
    h.bank.transactions.checking = [
      book({ entry_reference: 'TOO-OLD', booking_date: '2026-08-20' }),
      book({ entry_reference: 'OLDEST', booking_date: '2026-08-26' }),
      book({ entry_reference: 'RECENT', booking_date: '2026-10-01' }),
    ];
    h.bank.transactions.savings = [];
    h.bank.historyFrom = { checking: '2026-08-25', savings: '2026-08-25' };
  });

  it('first sync gets what the bank keeps instead of nothing, and says from when', async () => {
    const { connections: connected } = await connect(h.host); // syncFrom 2026-08-01
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });

    expect(report.accounts[0]).toMatchObject({ status: 'ok', fetched: 2, imported: 2 });
    expect(report.accounts[0].notes?.map(textEs).join(' ')).toMatch(/movimientos desde el 26\/08\/2026 \(pediste desde el 01\/08\/2026\)/);
    expect(connections[0].accounts[0].history).toMatchObject({ requestedFrom: '2026-08-01', earliest: '2026-08-26' });
    expect(connections[0].accounts[0].lastSyncedDate).toBe('2026-11-20');
  });

  it('with the exact range the same bank would have answered nothing (why longest is used)', async () => {
    const client = new EnableBankingClient(h.host, APP_ID);
    expect(await client.getAllTransactions('checking-1', '2026-08-01', '2026-11-20')).toEqual([]);
    expect(await client.getAllTransactions('checking-1', '2026-08-01', '2026-11-20', { strategy: 'longest' })).toHaveLength(2);
  });

  it('does not mark an account as synced when the bank returns nothing at all', async () => {
    h.bank.transactions.checking = [];
    const { connections: connected } = await connect(h.host);
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });

    expect(report.accounts[0].status).toBe('blocked');
    expect(textEs(report.accounts[0].message)).toMatch(/no ha devuelto ningún movimiento desde el 01\/08\/2026.*no se da por sincronizada/i);
    expect(connections[0].accounts[0].lastSyncedDate).toBeUndefined();
    expect(connections[0].accounts[0].history).toMatchObject({ requestedFrom: '2026-08-01', earliest: undefined });
    // The next sync tries the same range again.
    h.bank.requests = [];
    await runSync({ host: h.host, config, connections, now: new Date('2026-11-21T10:00:00') });
    expect(h.bank.transactionRequests('checking')[0].query.get('date_from')).toBe('2026-08-01');
  });

  it('after months without syncing, asks for the longest history again', async () => {
    const { connections: connected } = await connect(h.host);
    const stale = mapAll(connected).map((c) => ({
      ...c,
      accounts: c.accounts.map((a) => ({ ...a, lastSyncedDate: '2026-07-01' })),
    }));
    h.bank.requests = [];
    const { report } = await runSync({ host: h.host, config, connections: stale, now: new Date('2026-11-20T10:00:00') });
    const query = h.bank.transactionRequests('checking')[0].query;
    expect(query.get('strategy')).toBe('longest');
    expect(query.get('date_from')).toBe('2026-08-01'); // never before the chosen start
    expect(report.accounts[0].imported).toBe(2);
  });
});

describe('when a request gets no answer', () => {
  it('explains how to approve the host instead of a generic error', async () => {
    h.bank.blocked = 'host';
    const error = await new EnableBankingClient(h.host, APP_ID).getApplication().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkBlockedError);
    const message = errorEs(error);
    expect(message).toMatch(/Ajustes → Complementos/);
    expect(message).toMatch(/marca api\.enablebanking\.com en «Hosts de red»/);
  });

  it('does not send you to approve the host when it is the connection that fails', async () => {
    h.bank.blocked = 'offline';
    const error = await new EnableBankingClient(h.host, APP_ID).getApplication().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkBlockedError);
    const message = errorEs(error);
    expect(message).toMatch(/^No se ha podido conectar con Enable Banking\. Comprueba tu conexión a internet/);
    expect(message).not.toMatch(/Hosts de red/);
    expect(message).toMatch(/\(Detalle: No se pudo completar la operación\. \[internal\]\)$/);
  });

  it('reports it once and does not keep asking for the other accounts', async () => {
    const { connections: connected } = await connect(h.host);
    h.bank.blocked = 'host';
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts.map((a) => a.status)).toEqual(['error', 'error']);
    expect(textEs(report.accounts[0].message)).toMatch(/Hosts de red/);
    expect(textEs(report.accounts[1].message)).toMatch(/^No se ha consultado/);
    expect(h.bank.blockedAttempts).toBe(2); // the list of banks and the first account
    expect(connections[0].accounts.every((a) => !a.lastSyncedDate)).toBe(true);
  });

  it('does not mistake an error answered by Enable Banking for a blocked request', async () => {
    h.bank.balances.checking = 'error'; // HTTP 500 from the API
    const { connections: connected } = await connect(h.host);
    const { report } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts[0].notes?.map(textEs).join(' ')).toMatch(/ASPSP error/);
    expect(report.accounts[0].notes?.map(textEs).join(' ')).not.toMatch(/Hosts de red/);
  });
});

describe('when the bank fails', () => {
  it('asks to renew only the account whose session the bank closed, and syncs the rest', async () => {
    const { connections: connected } = await connect(h.host);
    h.bank.failure.checking = { status: 401, body: { message: 'Session is closed' } };
    const { report } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts.map((a) => a.status)).toEqual(['reconnect', 'ok']);
    expect(textEs(report.accounts[0].message)).toMatch(/«Renovar»/);
  });

  it('says that it is the bank, in the language of the user, and keeps the window', async () => {
    const { connections: connected } = await connect(h.host);
    h.bank.failure.savings = { status: 500, body: { message: 'Internal server error', error: 'ASPSP_ERROR' } };
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts.map((a) => a.status)).toEqual(['ok', 'error']);
    expect(textEs(report.accounts[1].message)).toMatch(/^El banco no ha respondido/);
    expect(connections[0].accounts[1].lastSyncedDate).toBeUndefined();
  });
});

describe('asking for the consent', () => {
  it('asks for 5 minutes less, in case the clock of the computer is ahead', async () => {
    const client = new EnableBankingClient(h.host, APP_ID);
    const before = Date.now();
    const pending = await startBankAuthorization(client, {
      aspsp: { name: 'Banco Test', country: 'ES' },
      consentDays: 180,
      redirectUrl: 'https://localhost/callback',
    });
    const asked = new Date(pending.validUntil).getTime() - before - 180 * 86_400_000;
    expect(asked).toBeGreaterThanOrEqual(-300_000);
    expect(asked).toBeLessThan(-290_000);
  });
});

describe('telling the bank that the user is there', () => {
  const now = new Date('2026-11-20T10:00:00');
  const bank = { name: 'Banco Test', country: 'ES' };
  const dataRequests = () => h.bank.requests.filter((r) => r.path.startsWith('/accounts/'));
  async function sync() {
    const { connections: connected } = await connect(h.host);
    return runSync({ host: h.host, config, connections: mapAll(connected), now });
  }

  it('sends what it knows in every read, which then do not use up the daily limit', async () => {
    h.bank.banks = [{ ...bank, required_psu_headers: ['psu-user-agent'] }];
    h.bank.rateLimited = true; // only for reads without the user
    const { report, connections } = await sync();
    expect(report.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
    expect(dataRequests().length).toBeGreaterThan(3);
    for (const { psu } of dataRequests()) {
      expect(psu).toEqual({ 'Psu-User-Agent': navigator.userAgent, 'Psu-Accept-Language': navigator.language });
    }
    expect(connections[0].accounts[0].reads).toEqual({ date: '2026-11-20', count: 0, present: 1 });
    expect(readsToday(connections[0].accounts, '2026-11-20')).toBe(0);
    expect(readsToday(connections[0].accounts, '2026-11-20', 'present')).toBe(1);
  });

  it('sends nothing if the bank requires something it does not have: all or none', async () => {
    h.bank.banks = [{ ...bank, required_psu_headers: ['Psu-Ip-Address', 'Psu-User-Agent'] }];
    const { report, connections } = await sync();
    expect(report.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
    expect(dataRequests().every((r) => Object.keys(r.psu).length === 0)).toBe(true);
    expect(connections[0].accounts[0].reads).toEqual({ date: '2026-11-20', count: 1 });
  });

  it('reads as before if the bank rejects them, and does not insist', async () => {
    h.bank.banks = [bank];
    h.bank.rejectsPresence = true;
    const { report, connections } = await sync();
    expect(report.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
    expect(dataRequests().filter((r) => Object.keys(r.psu).length > 0)).toHaveLength(1);
    expect(connections[0].accounts.map((a) => a.reads?.count)).toEqual([1, 1]);
  });

  it.each(['error', 'too large'] as const)('reads as before without the list of banks (%s)', async (banks) => {
    h.bank.banks = banks;
    const { report, connections } = await sync();
    expect(report.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
    expect(connections[0].accounts[0].reads).toEqual({ date: '2026-11-20', count: 1 });
  });

  it('asks for the list of banks of people’s accounts once, not in every sync', async () => {
    h.bank.banks = [bank];
    const first = await sync();
    await runSync({ host: h.host, config, connections: first.connections, now });
    const lists = h.bank.requests.filter((r) => r.path === '/aspsps');
    expect(lists.map((r) => Object.fromEntries(r.query))).toEqual([{ country: 'ES', psu_type: 'personal', service: 'AIS' }]);
  });

  it('counts apart the reads of a day that started without it', async () => {
    const first = await sync();
    h.bank.banks = [bank];
    const second = await runSync({ host: h.host, config, connections: first.connections, now });
    const third = await runSync({ host: h.host, config, connections: second.connections, now });
    expect(third.connections[0].accounts[0].reads).toEqual({ date: '2026-11-20', count: 1, present: 2 });
  });
});

describe('two logins at the same bank', () => {
  const now = new Date('2026-11-20T10:00:00');
  const shared = { uid: 'savings-9', identification_hash: 'hash-savings', account_id: { iban: IBAN_SAVINGS }, name: 'Conjunta', currency: 'EUR' };
  const partner = { uid: 'checking-9', identification_hash: 'hash-partner', account_id: { iban: 'ES1000492352082414205416' }, name: 'Otra nómina', currency: 'EUR' };

  async function synced() {
    const { connections: connected } = await connect(h.host);
    return (await runSync({ host: h.host, config, connections: mapAll(connected), now })).connections;
  }

  it.each([
    ['no account in common', [partner]],
    ['a joint account in common', [partner, shared]],
    ['only the joint account', [shared]],
  ])('keeps the first when the second has %s', async (_, accounts) => {
    const first = await synced();
    h.bank.loginAccounts = accounts;
    const { connections, connection, replaced } = await connect(h.host, first);
    expect(replaced).toBeUndefined();
    expect(connections.map((c) => c.sessionId)).toEqual(['session-1', 'session-2']);
    expect(connections[0]).toEqual(first[0]);
    // The second starts from scratch: the joint account already syncs through the first.
    expect(connection.accounts.every((a) => a.wealthfolioAccountId === null && !a.lastSyncedDate)).toBe(true);
  });

  it('does not touch the one being renewed if another person logs in', async () => {
    const first = await synced();
    h.bank.loginAccounts = [partner];
    const { connections, replaced } = await connect(h.host, first, undefined, 'session-1');
    expect(replaced).toBeUndefined();
    expect(connections).toHaveLength(2);
  });

  it('does not lose an account of the one being renewed if the two share a joint account', async () => {
    const first = await synced();
    h.bank.loginAccounts = [partner, shared];
    const wrongLogin = await connect(h.host, first, undefined, 'session-1');
    expect(wrongLogin.replaced).toBeUndefined();
    expect(wrongLogin.connections[0]).toEqual(first[0]);
    // With the other login already connected, it is that one that is renewed.
    const again = await connect(h.host, wrongLogin.connections, undefined, 'session-1');
    expect(again.replaced?.sessionId).toBe('session-2');
    expect(again.connections.map((c) => c.sessionId)).toEqual(['session-1', 'session-3']);
  });

  it('replaces the one being renewed if it brings a new account and keeps those that sync', async () => {
    const first = await synced();
    first[0].accounts[0].wealthfolioAccountId = null;
    h.bank.loginAccounts = [shared, partner];
    const { replaced, connections } = await connect(h.host, first, undefined, 'session-1');
    expect(replaced?.sessionId).toBe('session-1');
    expect(connections[0].accounts.map((a) => a.wealthfolioAccountId)).toEqual(['wf-savings', null]);
  });

  it('replaces the one being renewed, even if the bank shares fewer accounts', async () => {
    const first = await synced();
    h.bank.loginAccounts = [shared];
    const { connections, replaced } = await connect(h.host, first, undefined, 'session-1');
    expect(replaced?.sessionId).toBe('session-1');
    expect(connections).toHaveLength(1);
    expect(connections[0].accounts[0]).toMatchObject({ wealthfolioAccountId: 'wf-savings', lastSyncedDate: '2026-11-20' });
  });

  it('renews each one on its own, and a sync writes in the right one', async () => {
    const first = await synced();
    h.bank.loginAccounts = [partner, shared];
    const both = (await connect(h.host, first)).connections;
    const after = structuredClone(both);
    after[0].accounts[1].lastSyncedDate = '2026-11-21';
    const merged = mergeSynced(both, both, after);
    expect(merged).toEqual(after);
    expect(merged[1].accounts[1].lastSyncedDate).toBeUndefined();

    h.bank.loginAccounts = undefined;
    const renewed = await connect(h.host, both, undefined, 'session-1');
    expect(renewed.replaced?.sessionId).toBe('session-1');
    expect(renewed.connections.map((c) => c.sessionId)).toEqual(['session-2', 'session-3']);
    // Renewed while the sync ran: what it wrote in the old session goes to the new one.
    expect(mergeSynced(renewed.connections, both, after)[1].accounts[1].lastSyncedDate).toBe('2026-11-21');
  });

  it('tells them apart by an account that only one has', async () => {
    const first = await synced();
    expect(connectionName(first[0], first)).toBe('Banco Test');
    h.bank.loginAccounts = [shared, partner];
    const { connections } = await connect(h.host, first);
    expect(connections.map((c) => connectionName(c, connections))).toEqual([
      'Banco Test (ES91 •••• 1332)',
      'Banco Test (ES10 •••• 5416)',
    ]);
  });
});

describe('changes made while a sync runs', () => {
  const now = new Date('2026-11-20T10:00:00');
  const change = (connections: BankConnection[], key: string, patch: Partial<LinkedAccount>): BankConnection[] =>
    connections.map((c) => ({ ...c, accounts: c.accounts.map((a) => (a.key === key ? { ...a, ...patch } : a)) }));
  const account = (connections: BankConnection[], key: string) =>
    connections.flatMap((c) => c.accounts).find((a) => a.key === key)!;

  async function synced() {
    const { connections: connected } = await connect(h.host);
    const before = mapAll(connected);
    const { connections: after } = await runSync({ host: h.host, config, connections: before, now });
    return { before, after };
  }

  it('saves what the sync returns when nothing changed', async () => {
    const { before, after } = await synced();
    expect(mergeSynced(before, before, after)).toEqual(after);
  });

  it('keeps another destination or start date, which do not count as synced, and saves the rest', async () => {
    const { before, after } = await synced();
    const moved = mergeSynced(change(before, 'hash-checking', { wealthfolioAccountId: 'wf-other', syncFromConfirmed: false }), before, after);
    expect(account(moved, 'hash-checking')).toMatchObject({ wealthfolioAccountId: 'wf-other', syncFromConfirmed: false, reads: { count: 1 } });
    expect(account(moved, 'hash-checking').lastSyncedDate).toBeUndefined();
    expect(account(moved, 'hash-checking').pendingNotes).toBeUndefined();
    expect(account(moved, 'hash-savings')).toEqual(account(after, 'hash-savings'));

    const earlier = mergeSynced(change(before, 'hash-checking', { syncFrom: '2026-06-01' }), before, after);
    expect(account(earlier, 'hash-checking')).toMatchObject({ syncFrom: '2026-06-01' });
    expect(account(earlier, 'hash-checking').lastSyncedDate).toBeUndefined();
  });

  it('does not bring back a bank disconnected meanwhile', async () => {
    const { before, after } = await synced();
    expect(mergeSynced([], before, after)).toEqual([]);
  });

  it('keeps the new session of a bank renewed meanwhile, whose reads start from zero', async () => {
    const { before, after } = await synced();
    const { connections: renewed } = await connect(h.host, before);
    const merged = mergeSynced(renewed, before, after);
    expect(merged[0].sessionId).toBe('session-2');
    expect(account(merged, 'hash-checking')).toMatchObject({ uid: 'checking-2', lastSyncedDate: '2026-11-20' });
    expect(account(merged, 'hash-checking').reads).toBeUndefined();
  });

  it('removes what the sync removed', async () => {
    const { before, after } = await synced();
    const held = change(before, 'hash-checking', { balanceOutdated: true, retryFrom: '2026-11-01' });
    const done = change(after, 'hash-checking', { balanceOutdated: undefined, retryFrom: undefined });
    const merged = account(mergeSynced(held, held, done), 'hash-checking');
    expect(merged).not.toHaveProperty('balanceOutdated');
    expect(merged).not.toHaveProperty('retryFrom');
  });
});

describe('the start date suggested for a first sync', () => {
  const stored = (id: string, date: string, sourceRecordId?: string) =>
    h.activities.stored.push({ id, date, sourceRecordId, accountId: 'wf-checking', activityType: 'DEPOSIT', symbol: '', currency: 'EUR' } as ActivityImport);
  const lastDay = () => lastDayFromElsewhere(h.host.activities, 'wf-checking');

  it('comes from the newest activity the add-on did not import', async () => {
    expect(await lastDay()).toBeNull();
    stored('csv-1', '2026-09-28');
    stored('csv-2', '2026-09-30');
    expect(await lastDay()).toBe('2026-09-30');
    // Those of the add-on are recognised if read again.
    stored('own', '2026-11-10', 'ref:C1|2026-11-10|-10.00');
    expect(await lastDay()).toBe('2026-09-30');
    expect(h.activities.searches.every((s) => JSON.stringify(s.filters.accountIds) === '["wf-checking"]')).toBe(true);
  });

  it('goes by the Spanish day and looks past the first page', async () => {
    stored('csv', '2026-09-30T23:30:00+02:00');
    for (let n = 0; n < 120; n++) stored(`own-${n}`, '2026-11-10', `ref:C${n}|2026-11-10|-10.00`);
    expect(await lastDay()).toBe('2026-09-30');
  });

  it('is none when something was added after the add-on’s movements: it could skip some', async () => {
    stored('csv', '2026-09-30');
    stored('own', '2026-11-10', 'ref:C1|2026-11-10|-10.00');
    stored('by-hand', '2026-11-15');
    expect(await lastDay()).toBeNull();
  });
});

describe('renewing the bank consent', () => {
  it('keeps held-back movements, the chosen start date and the balance', async () => {
    h.bank.transactions.checking = [
      book({ entry_reference: 'P', status: 'PDNG', booking_date: null, transaction_date: '2026-10-20' }),
    ];
    const { connections: connected } = await connect(h.host);
    const synced = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    const before = synced.connections[0].accounts[0];
    expect(before.retryFrom).toBe('2026-10-20');
    expect(before.history).toBeDefined();

    const { connections: renewed } = await connect(h.host, synced.connections);
    const after = renewed[0].accounts[0];
    expect(after.uid).toBe('checking-2');
    expect(after).toMatchObject({
      retryFrom: '2026-10-20',
      syncFromConfirmed: true,
      bankBalance: before.bankBalance,
      history: before.history,
      lastSyncedDate: '2026-11-20',
    });
  });
});

describe('own transfers without IBAN', () => {
  it('pairs a card repayment between two synced accounts as an internal transfer', async () => {
    h.accountTypes['wf-savings'] = 'CREDIT_CARD';
    h.bank.transactions.checking = [
      book({ entry_reference: 'LIQ', booking_date: '2026-11-03', remittance_information: ['LIQUIDACION TARJETA 4B'], transaction_amount: { amount: '321.45', currency: 'EUR' } }),
      book({ entry_reference: 'SHOP', booking_date: '2026-11-04', creditor: { name: 'ZARA' }, transaction_amount: { amount: '59.90', currency: 'EUR' } }),
    ];
    h.bank.transactions.savings = [
      book({ entry_reference: 'PAY', credit_debit_indicator: 'CRDT', booking_date: '2026-11-05', remittance_information: ['PAGO RECIBIDO'], transaction_amount: { amount: '321.45', currency: 'EUR' } }),
      book({ entry_reference: 'REFUND', credit_debit_indicator: 'CRDT', booking_date: '2026-11-06', remittance_information: ['DEVOLUCION ZARA'], transaction_amount: { amount: '19.99', currency: 'EUR' } }),
    ];
    const { connections: connected } = await connect(h.host);
    const { report } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });

    expect(report.ownTransfers).toBe(1);
    const byRef = Object.fromEntries(h.activities.stored.map((r) => [String(r.sourceRecordId).split('|')[0], r]));
    expect(byRef['ref:LIQ']).toMatchObject({ activityType: 'TRANSFER_OUT', isExternal: false });
    expect(byRef['ref:PAY']).toMatchObject({ activityType: 'TRANSFER_IN', isExternal: false });
    expect(byRef['ref:SHOP'].activityType).toBe('WITHDRAWAL');
    expect(byRef['ref:REFUND'].activityType).toBe('DEPOSIT');
  });

  it('can be turned off', async () => {
    h.accountTypes['wf-savings'] = 'CREDIT_CARD';
    h.bank.transactions.checking = [book({ entry_reference: 'LIQ', transaction_amount: { amount: '321.45', currency: 'EUR' } })];
    h.bank.transactions.savings = [
      book({ entry_reference: 'PAY', credit_debit_indicator: 'CRDT', transaction_amount: { amount: '321.45', currency: 'EUR' } }),
    ];
    const { connections: connected } = await connect(h.host);
    const { report } = await runSync({ host: h.host, config, connections: mapAll(connected), detectOwnTransfers: false, now: new Date('2026-11-20T10:00:00') });
    expect(report.ownTransfers).toBe(0);
    expect(h.activities.stored.map((r) => r.activityType)).toEqual(['WITHDRAWAL', 'DEPOSIT']);
  });
});

describe('bank balance', () => {
  it('stores the booked balance and reads it at most once a day', async () => {
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.connections[0].accounts[0].bankBalance).toMatchObject({ amount: '1480.00', type: 'ITBD', referenceDate: '2026-11-20' });
    expect(first.connections[0].accounts[1].bankBalance).toMatchObject({ amount: '501.23', type: 'CLBD' });

    h.bank.requests = [];
    await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-20T18:00:00') });
    expect(h.bank.requests.filter((r) => r.path.endsWith('/balances'))).toHaveLength(0);

    await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T08:00:00') });
    expect(h.bank.requests.filter((r) => r.path.endsWith('/balances'))).toHaveLength(2);
  });

  it('does not fail the sync when the bank cannot give the balance', async () => {
    h.bank.balances.checking = 'error';
    const { connections: connected } = await connect(h.host);
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(report.accounts[0].status).toBe('ok');
    expect(report.accounts[0].imported).toBe(3);
    expect(report.accounts[0].notes?.map(textEs).join(' ')).toMatch(/No se pudo leer el saldo/);
    expect(connections[0].accounts[0].bankBalance).toBeUndefined();
  });

  it('marks the balance as out of date when a later sync of the day imports movements', async () => {
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    // Read after downloading the movements: it already includes them.
    expect(first.connections[0].accounts.map((a) => a.balanceOutdated)).toEqual([undefined, undefined]);

    h.bank.transactions.checking.push(
      book({ entry_reference: 'C5', booking_date: '2026-11-20', creditor: { name: 'FARMACIA' } }),
    );
    h.bank.requests = [];
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-20T18:00:00') });
    expect(second.report.accounts.map((a) => a.imported)).toEqual([1, 0]);
    expect(h.bank.requests.filter((r) => r.path.endsWith('/balances'))).toHaveLength(0);
    // Only the account that got movements; the other one's balance still holds.
    expect(second.connections[0].accounts.map((a) => a.balanceOutdated)).toEqual([true, undefined]);

    // Nothing new later that day: it stays out of date until the balance is read again.
    const third = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-20T20:00:00') });
    expect(third.connections[0].accounts[0].balanceOutdated).toBe(true);

    const nextDay = await runSync({ host: h.host, config, connections: third.connections, now: new Date('2026-11-21T08:00:00') });
    expect(nextDay.connections[0].accounts[0].balanceOutdated).toBeUndefined();
  });

  it('updates on request only the balances that are out of date, one read each', async () => {
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    const outdated = structuredClone(first.connections);
    outdated[0].accounts[0].balanceOutdated = true;
    h.bank.balances.checking = [{ balance_amount: { amount: '1470.00', currency: 'EUR' }, balance_type: 'ITBD' }];
    h.bank.requests = [];

    const { connections, updated, failures } = await refreshBalances({
      host: h.host,
      config,
      connections: outdated,
      keys: ['hash-checking'],
      now: new Date('2026-11-20T18:00:00'),
    });
    expect([updated, failures]).toEqual([1, []]);
    expect(h.bank.requests.map((r) => r.path).filter((path) => path !== '/aspsps')).toEqual(['/accounts/checking-1/balances']);
    expect(connections[0].accounts[0].bankBalance).toMatchObject({ amount: '1470.00', fetchedAt: new Date('2026-11-20T18:00:00').toISOString() });
    expect(connections[0].accounts[0].balanceOutdated).toBeUndefined();
    expect(connections[0].accounts[1]).toEqual(outdated[0].accounts[1]);
  });

  it('keeps the balance out of date and says why when the bank refuses the read', async () => {
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    first.connections[0].accounts[0].balanceOutdated = true;
    h.bank.balances.checking = 'error';

    const { connections, updated, failures } = await refreshBalances({
      host: h.host,
      config,
      connections: first.connections,
      keys: ['hash-checking'],
    });
    expect(updated).toBe(0);
    expect(failures.map((f) => [f.key, textEs(f.error)])).toEqual([['hash-checking', expect.stringMatching(/ASPSP error/)]]);
    expect(connections[0].accounts[0]).toMatchObject({ balanceOutdated: true, bankBalance: { amount: '1480.00' } });
  });
});

describe('card payments the bank names later', () => {
  const cardPayment = (overrides: Parameters<typeof book>[0] = {}) =>
    book({
      entry_reference: 'CARD',
      booking_date: '2026-11-19',
      remittance_information: ['PAGO CON TARJETA EN SUPERMERCADOS'],
      transaction_amount: { amount: '23.45', currency: 'EUR' },
      ...overrides,
    });
  const notes = (r: { notes?: unknown[] }) => (r.notes ?? []).map((n) => textEs(n as Parameters<typeof textEs>[0])).join(' ');
  const CONCEPT = 'PAGO CON TARJETA EN SUPERMERCADOS';
  const NAMED = 'MERCADONA · PAGO CON TARJETA EN SUPERMERCADOS';

  beforeEach(() => {
    h.bank.transactions.savings = [];
  });

  it("imports it at once with the bank's description and puts the shop's name in front when it arrives", async () => {
    h.bank.transactions.checking = [cardPayment()];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.accounts[0]).toMatchObject({ imported: 1, notesWaiting: 1 });
    expect(h.activities.stored.map((r) => r.description)).toEqual([CONCEPT]);
    expect(notes(first.report.accounts[0])).toMatch(
      /1 movimiento\(s\) todavía sin el nombre del comercio, ordenante o beneficiario.*14 días/,
    );
    expect(first.connections[0].accounts[0]).toMatchObject({
      retryFrom: '2026-11-19',
      pendingNotes: {
        'ref:CARD|2026-11-19|-23.45': { date: '2026-11-19', currency: 'EUR', amount: '23.45' },
      },
    });
    // Just imported: its type is known without reading Wealthfolio.
    expect(h.activities.searches).toHaveLength(0);

    // Renewing the consent keeps the list.
    const { connections: renewed } = await connect(h.host, first.connections);
    expect(renewed[0].accounts[0].pendingNotes).toEqual(first.connections[0].accounts[0].pendingNotes);

    // Still no name: nothing changes. The account is read once, to tell transfers apart.
    const second = await runSync({ host: h.host, config, connections: renewed, now: new Date('2026-11-21T10:00:00') });
    expect(h.activities.updates).toHaveLength(0);
    expect(h.activities.searches).toEqual([{ page: 0, filters: { accountIds: ['wf-checking'] } }]);
    expect(second.report.accounts[0]).toMatchObject({ imported: 0, duplicates: 1, notesWaiting: 1, transfersWaiting: 0 });
    expect(notes(second.report.accounts[0])).toMatch(/^1 movimiento\(s\) todavía sin el nombre/);

    h.bank.transactions.checking = [cardPayment({ creditor: { name: 'MERCADONA' } })];
    const third = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-23T10:00:00') });
    expect(h.activities.updates).toEqual([
      {
        id: 'act-1',
        accountId: 'wf-checking',
        activityType: 'WITHDRAWAL',
        activityDate: '2026-11-19T00:00:00+00:00',
        currency: 'EUR',
        description: NAMED,
      },
    ]);
    expect(h.activities.stored.map((r) => r.description)).toEqual([NAMED]);
    expect(third.report.accounts[0]).toMatchObject({ imported: 0, notesWritten: 1, notesWaiting: 0 });
    expect(notes(third.report.accounts[0])).toMatch(/1 descripción\(es\) actualizada\(s\) con el nombre delante/);
    expect(third.connections[0].accounts[0].pendingNotes).toBeUndefined();
    expect(third.connections[0].accounts[0].retryFrom).toBeUndefined();

    // Read only from that account, once per sync, and updated once: later syncs leave it alone.
    expect(h.activities.searches).toEqual([
      { page: 0, filters: { accountIds: ['wf-checking'] } },
      { page: 0, filters: { accountIds: ['wf-checking'] } },
    ]);
    await runSync({ host: h.host, config, connections: third.connections, now: new Date('2026-11-24T10:00:00') });
    expect(h.activities.updates).toHaveLength(1);
    expect(h.activities.searches).toHaveLength(2);
  });

  describe('when it was changed in Wealthfolio before the name arrives', () => {
    /** Imports the payment, applies the change and syncs again with the name. */
    async function nameAfter(change: () => void) {
      h.bank.transactions.checking = [cardPayment()];
      const { connections: connected } = await connect(h.host);
      const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
      change();
      h.bank.transactions.checking = [cardPayment({ creditor: { name: 'MERCADONA' } })];
      return runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-23T10:00:00') });
    }

    it.each(['Cena con amigos', `Cena · ${CONCEPT}`, ''])('leaves the description as it is (%j), and says so once', async (description) => {
      const second = await nameAfter(() => h.activities.edit('act-1', { description }));
      expect(h.activities.updates).toHaveLength(0);
      expect(h.activities.stored[0].description).toBe(description);
      expect(second.report.accounts[0]).toMatchObject({ notesWritten: 0, notesWaiting: 0 });
      expect(noticesEs(second).join()).toMatch(/los has cambiado en Wealthfolio y su descripción se deja como está: 19\/11\/2026 23\.45 EUR/);
      expect(second.connections[0].accounts[0].pendingNotes).toBeUndefined();

      const third = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-24T10:00:00') });
      expect(third.notices).toEqual([]);
    });

    it('writes the name and leaves the note you wrote', async () => {
      const second = await nameAfter(() => h.activities.edit('act-1', { comment: 'Cena con amigos' }));
      expect(h.activities.updates).toHaveLength(1);
      expect(h.activities.updates[0]).not.toHaveProperty('comment');
      expect(h.activities.stored[0]).toMatchObject({ description: NAMED, comment: 'Cena con amigos' });
      expect(second.report.accounts[0]).toMatchObject({ notesWritten: 1, notesWaiting: 0 });
    });

    it('leaves it as it is if you moved the text to the note by hand', async () => {
      await nameAfter(() => h.activities.edit('act-1', { description: '', comment: 'Cena con amigos' }));
      expect(h.activities.updates).toHaveLength(0);
      expect(h.activities.stored[0]).toMatchObject({ description: '', comment: 'Cena con amigos' });
    });

    it('keeps the type and the date it has now, and writes the name if the description is still the one imported', async () => {
      const second = await nameAfter(() => h.activities.edit('act-1', { activityType: 'FEE', date: '2026-11-18T10:00:00+00:00' }));
      expect(h.activities.updates).toEqual([
        {
          id: 'act-1',
          accountId: 'wf-checking',
          activityType: 'FEE',
          activityDate: '2026-11-18T10:00:00+00:00',
          currency: 'EUR',
          description: NAMED,
        },
      ]);
      expect(second.report.accounts[0]).toMatchObject({ notesWritten: 1, notesWaiting: 0 });
    });

    it('writes the name on a movement turned into a transfer, and changes nothing else', async () => {
      const second = await nameAfter(() => h.activities.edit('act-1', { activityType: 'TRANSFER_OUT' }));
      // No amount nor metadata: Wealthfolio keeps what is not sent, the link included.
      expect(h.activities.updates).toEqual([
        {
          id: 'act-1',
          accountId: 'wf-checking',
          activityType: 'TRANSFER_OUT',
          activityDate: '2026-11-19T00:00:00+00:00',
          currency: 'EUR',
          description: NAMED,
        },
      ]);
      expect(second.report.accounts[0]).toMatchObject({ notesWritten: 1, notesWaiting: 0 });
      expect(second.connections[0].accounts[0].pendingNotes).toBeUndefined();
    });

    it('leaves the description of a transfer as it is if it was edited, and says so', async () => {
      const second = await nameAfter(() =>
        h.activities.edit('act-1', { activityType: 'TRANSFER_OUT', description: 'Recarga de noviembre' }),
      );
      expect(h.activities.updates).toHaveLength(0);
      expect(h.activities.stored[0].description).toBe('Recarga de noviembre');
      expect(noticesEs(second).join()).toMatch(/los has cambiado en Wealthfolio y su descripción se deja como está/);
      expect(second.connections[0].accounts[0].pendingNotes).toBeUndefined();
    });

    it('does nothing if the description already has the name', async () => {
      const second = await nameAfter(() => h.activities.edit('act-1', { description: NAMED }));
      expect(h.activities.updates).toHaveLength(0);
      expect(notes(second.report.accounts[0])).not.toMatch(/has cambiado|No se pudo/);
      expect(second.connections[0].accounts[0].pendingNotes).toBeUndefined();
    });

    it('never overwrites it when it cannot be read: says so and tries again', async () => {
      const second = await nameAfter(() => {
        h.activities.edit('act-1', { description: 'Cena con amigos' });
        h.activities.failSearch = true;
      });
      expect(h.activities.updates).toHaveLength(0);
      expect(second.report.accounts[0]).toMatchObject({ status: 'ok', notesWritten: 0, notesWaiting: 1 });
      expect(notes(second.report.accounts[0])).toMatch(/No se pudo escribir la descripción del movimiento del 19\/11\/2026.*Se volverá a intentar/);

      h.activities.failSearch = false;
      const third = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-24T10:00:00') });
      expect(h.activities.updates).toHaveLength(0);
      expect(h.activities.stored[0].description).toBe('Cena con amigos');
      expect(third.connections[0].accounts[0].pendingNotes).toBeUndefined();
    });

    describe('and it was imported by 1.15.0, with the text in the note', () => {
      it.each([
        ['copied to the description by Wealthfolio 3.14.0', { description: CONCEPT, comment: CONCEPT }],
        ['in the note alone', { description: undefined, comment: CONCEPT }],
        ['with the name already in the note', { description: CONCEPT, comment: NAMED }],
      ])('moves it to the description, %s', async (_, texts) => {
        // Not modified: as it was imported.
        const second = await nameAfter(() => Object.assign(h.activities.stored[0], texts));
        expect(h.activities.updates.map((u) => [u.description, u.comment])).toEqual([[NAMED, null]]);
        expect(h.activities.stored[0]).toMatchObject({ description: NAMED, comment: undefined });
        expect(second.report.accounts[0]).toMatchObject({ notesWritten: 1, notesWaiting: 0 });
      });

      it.each([
        ['copied', { description: CONCEPT, comment: CONCEPT }],
        ['in the note alone', { description: undefined, comment: CONCEPT }],
      ])('also when it is a transfer now (%s)', async (_, texts) => {
        await nameAfter(() => h.activities.edit('act-1', { ...texts, activityType: 'TRANSFER_OUT' }));
        expect(h.activities.stored[0]).toMatchObject({ activityType: 'TRANSFER_OUT', description: NAMED, comment: undefined });
      });

      it('leaves the note you wrote over the copy', async () => {
        await nameAfter(() => h.activities.edit('act-1', { description: CONCEPT, comment: 'Cena con amigos' }));
        expect(h.activities.stored[0]).toMatchObject({ description: NAMED, comment: 'Cena con amigos' });
      });

      it('leaves it all as it is if the text was in the note alone and you changed it', async () => {
        const second = await nameAfter(() => h.activities.edit('act-1', { description: undefined, comment: 'Cena con amigos' }));
        expect(h.activities.updates).toHaveLength(0);
        expect(noticesEs(second).join()).toMatch(/los has cambiado en Wealthfolio/);
      });
    });

    it('finds it past the first page of newer movements', async () => {
      const second = await nameAfter(() => {
        for (let n = 0; n < 150; n++) {
          h.activities.stored.push({ ...h.activities.stored[0], id: `new-${n}`, sourceRecordId: `new-${n}`, date: '2026-11-22' });
        }
      });
      expect(h.activities.searches.map((s) => s.page)).toEqual([0, 1]);
      expect(h.activities.updates.map((u) => u.id)).toEqual(['act-1']);
      expect(second.report.accounts[0]).toMatchObject({ notesWritten: 1 });
    });
  });

  it(`leaves the bank's description after ${NAME_WAIT_DAYS} days without the name, and says so`, async () => {
    h.bank.transactions.checking = [cardPayment({ booking_date: '2026-11-01' })];
    const { connections: connected } = await connect(h.host);
    const day13 = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-14T10:00:00') });
    expect(day13.report.accounts[0]).toMatchObject({ imported: 1, notesWaiting: 1 });

    const day14 = await runSync({ host: h.host, config, connections: day13.connections, now: new Date('2026-11-15T10:00:00') });
    expect(h.bank.transactionRequests('checking').at(-1)?.query.get('date_from')).toBe('2026-11-01');
    expect(h.activities.updates).toHaveLength(0);
    expect(h.activities.stored.map((r) => r.description)).toEqual([CONCEPT]);
    expect(day14.report.accounts[0]).toMatchObject({ notesWithoutName: 1, notesWaiting: 0 });
    expect(noticesEs(day14).join()).toMatch(
      /1 movimiento\(s\) se queda\(n\) sin el nombre del comercio, ordenante o beneficiario, porque el banco no lo ha mandado en 14 días: 01\/11\/2026 23\.45 EUR\./,
    );
    expect(day14.connections[0].accounts[0].pendingNotes).toBeUndefined();

    // A name arriving later changes nothing.
    h.bank.transactions.checking = [cardPayment({ booking_date: '2026-11-01', creditor: { name: 'MERCADONA' } })];
    await runSync({ host: h.host, config, connections: day14.connections, now: new Date('2026-11-16T10:00:00') });
    expect(h.activities.updates).toHaveLength(0);
  });

  it(`does not follow payments older than ${NAME_WAIT_DAYS} days`, async () => {
    h.bank.transactions.checking = [cardPayment({ booking_date: '2026-10-01' })];
    const { connections: connected } = await connect(h.host);
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(h.activities.stored.map((r) => r.description)).toEqual([CONCEPT]);
    expect(report.accounts[0]).toMatchObject({ imported: 1, notesWaiting: 0 });
    expect(connections[0].accounts[0].pendingNotes).toBeUndefined();
  });

  it('updates the activity Wealthfolio names when validating, not the id the import returns', async () => {
    h.bank.transactions.checking = [cardPayment()];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.connections[0].accounts[0].pendingNotes?.['ref:CARD|2026-11-19|-23.45']).not.toHaveProperty('activityId');

    h.bank.transactions.checking = [cardPayment({ creditor: { name: 'MERCADONA' } })];
    await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T10:00:00') });
    expect(h.activities.updates.map((u) => [u.id, u.description])).toEqual([['act-1', NAMED]]);
  });

  it('drops what lists saved by earlier versions carry: the wrong activity id of 1.7.0, the type and the time', async () => {
    h.bank.transactions.checking = [cardPayment()];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    const saved = first.connections.map((c) => ({
      ...c,
      accounts: c.accounts.map((a) => ({
        ...a,
        pendingNotes: a.pendingNotes && {
          'ref:CARD|2026-11-19|-23.45': {
            ...a.pendingNotes['ref:CARD|2026-11-19|-23.45'],
            activityId: 'import-1',
            activityType: 'WITHDRAWAL',
            activityDate: '2026-11-19T19:30:00+01:00',
          },
        },
      })),
    }));

    // Still no name: the list is saved again without them.
    const second = await runSync({ host: h.host, config, connections: saved, now: new Date('2026-11-21T10:00:00') });
    expect(second.connections[0].accounts[0].pendingNotes).toEqual({
      'ref:CARD|2026-11-19|-23.45': { date: '2026-11-19', currency: 'EUR', amount: '23.45' },
    });

    h.bank.transactions.checking = [cardPayment({ creditor: { name: 'MERCADONA' } })];
    const third = await runSync({ host: h.host, config, connections: saved, now: new Date('2026-11-21T10:00:00') });
    expect(h.activities.updates.map((u) => u.id)).toEqual(['act-1']);
    expect(third.report.accounts[0]).toMatchObject({ notesWritten: 1, notesWaiting: 0 });
  });

  it('retries when Wealthfolio refuses the change, says so and gives up after 30 days', async () => {
    h.bank.transactions.checking = [cardPayment({ booking_date: '2026-11-10' })];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-12T10:00:00') });

    h.activities.failUpdate = true;
    h.bank.transactions.checking = [cardPayment({ booking_date: '2026-11-10', creditor: { name: 'MERCADONA' } })];
    const refused = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-13T10:00:00') });
    expect(refused.report.accounts[0]).toMatchObject({ notesWritten: 0, notesWaiting: 1 });
    expect(notes(refused.report.accounts[0])).toMatch(/No se pudo escribir la descripción del movimiento del 10\/11\/2026 \(23\.45 EUR\).*Se volverá a intentar/);

    const late = await runSync({ host: h.host, config, connections: refused.connections, now: new Date('2026-12-10T10:00:00') });
    expect(late.report.accounts[0]).toMatchObject({ notesWaiting: 0 });
    expect(noticesEs(late).join()).toMatch(/se deja de intentar: 10\/11\/2026 23\.45 EUR/);
    expect(late.connections[0].accounts[0].pendingNotes).toBeUndefined();
  });

  it('a new Wealthfolio account starts without pending notes', async () => {
    h.bank.transactions.checking = [cardPayment()];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    h.accountTypes['wf-other'] = 'CASH';
    const moved = first.connections.map((c) => ({
      ...c,
      accounts: c.accounts.map((a) => ({ ...a, wealthfolioAccountId: 'wf-other', lastSyncedDate: undefined, syncFrom: '2026-11-15' })),
    }));
    h.bank.transactions.checking = [cardPayment({ creditor: { name: 'MERCADONA' } })];
    const second = await runSync({ host: h.host, config, connections: moved, now: new Date('2026-11-21T10:00:00') });
    expect(h.activities.updates).toHaveLength(0);
    expect(second.connections[0].accounts[0].pendingNotes).toBeUndefined();
    expect(h.activities.stored.filter((r) => r.accountId === 'wf-other').map((r) => r.description)).toEqual([NAMED]);
  });

  it('does not follow named movements, and follows transfers between your accounts like the rest', async () => {
    const roundUp = { booking_date: '2026-11-19', transaction_amount: { amount: '0.55', currency: 'EUR' } };
    const OUT = 'TRASPASO PROGRAMA TU CUENTA // TRASPASO A CUENTA';
    const IN = 'TRASPASO PROGRAMA TU CUENTA // TRASPASO DESDE CUENTA';
    const named = cardPayment({ entry_reference: 'NAMED', creditor: { name: 'MERCADONA' } });
    h.bank.transactions.checking = [named, book({ entry_reference: 'RND', remittance_information: [OUT], ...roundUp })];
    h.bank.transactions.savings = [
      book({ entry_reference: 'RNDIN', credit_debit_indicator: 'CRDT', remittance_information: [IN], ...roundUp }),
    ];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.ownTransfers).toBe(1);
    expect(first.report.accounts.map((a) => [a.notesWaiting, a.transfersWaiting])).toEqual([
      [1, 1],
      [1, 1],
    ]);
    expect(notes(first.report.accounts[1])).toMatch(/1 traspaso\(s\) entre tus cuentas todavía sin el nombre: .*14 días/);
    expect(h.activities.stored.map((r) => r.description)).toEqual([NAMED, OUT, IN]);
    expect(first.connections[0].accounts.map((a) => Object.keys(a.pendingNotes ?? {}))).toEqual([
      ['ref:RND|2026-11-19|-0.55'],
      ['ref:RNDIN|2026-11-19|0.55'],
    ]);

    // The withdrawal gets the name: only its description changes, and it stays a transfer.
    h.bank.transactions.checking = [
      named,
      book({ entry_reference: 'RND', creditor: { name: 'JUAN EJEMPLO' }, remittance_information: [OUT], ...roundUp }),
    ];
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T10:00:00') });
    expect(h.activities.updates).toEqual([
      {
        id: 'act-2',
        accountId: 'wf-checking',
        activityType: 'TRANSFER_OUT',
        activityDate: '2026-11-19T00:00:00+00:00',
        currency: 'EUR',
        description: `JUAN EJEMPLO · ${OUT}`,
      },
    ]);
    expect(second.report.accounts.map((a) => [a.notesWritten, a.notesWaiting])).toEqual([
      [1, 0],
      [0, 1],
    ]);

    // The deposit never gets one: after 14 days it is reported, apart from the rest.
    const day14 = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-12-03T10:00:00') });
    expect(h.activities.updates).toHaveLength(1);
    expect(day14.report.accounts[1]).toMatchObject({ notesWithoutName: 1, transfersWithoutName: 1, notesWaiting: 0 });
    expect(day14.notices).toEqual([
      {
        id: expect.any(String),
        at: new Date('2026-12-03T10:00:00').toISOString(),
        account: 'wf-savings',
        text: expect.anything(),
      },
    ]);
    expect(noticesEs(day14)).toEqual([
      '1 traspaso(s) entre tus cuentas se queda(n) sin el nombre, porque el banco no lo ha mandado en 14 días: 19/11/2026 0.55 EUR.',
    ]);
    expect(day14.connections[0].accounts.map((a) => a.pendingNotes)).toEqual([undefined, undefined]);
  });

  it('reports transfers apart from the rest, while they wait and when the wait ends', async () => {
    const roundUp = { booking_date: '2026-11-19', transaction_amount: { amount: '0.55', currency: 'EUR' } };
    h.bank.transactions.checking = [
      cardPayment(),
      book({ entry_reference: 'RND', remittance_information: ['TRASPASO PROGRAMA TU CUENTA // TRASPASO A CUENTA'], ...roundUp }),
    ];
    h.bank.transactions.savings = [
      book({ entry_reference: 'RNDIN', credit_debit_indicator: 'CRDT', remittance_information: ['TRASPASO PROGRAMA TU CUENTA // TRASPASO DESDE CUENTA'], ...roundUp }),
    ];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.accounts[0]).toMatchObject({ notesWaiting: 2, transfersWaiting: 1 });
    expect(notes(first.report.accounts[0])).toMatch(
      /1 movimiento\(s\) y 1 traspaso\(s\) todavía sin el nombre del comercio, ordenante o beneficiario: .*14 días/,
    );

    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T10:00:00') });
    expect(second.report.accounts[0]).toMatchObject({ notesWaiting: 2, transfersWaiting: 1 });

    const day14 = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-12-03T10:00:00') });
    expect(day14.report.accounts[0]).toMatchObject({ notesWithoutName: 2, transfersWithoutName: 1, notesWaiting: 0 });
    expect(new Set(day14.notices.map((notice) => notice.id)).size).toBe(day14.notices.length);
    expect(noticesEs(day14).slice(0, 2)).toEqual([
      '1 movimiento(s) se queda(n) sin el nombre del comercio, ordenante o beneficiario, porque el banco no lo ha mandado en 14 días: 19/11/2026 23.45 EUR.',
      '1 traspaso(s) entre tus cuentas se queda(n) sin el nombre, porque el banco no lo ha mandado en 14 días: 19/11/2026 0.55 EUR.',
    ]);
  });

  it('counts as a transfer what you turned into one in Wealthfolio, and the rest if it cannot read it', async () => {
    h.bank.transactions.checking = [cardPayment()];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(first.report.accounts[0]).toMatchObject({ notesWaiting: 1, transfersWaiting: 0 });

    h.activities.edit('act-1', { activityType: 'TRANSFER_OUT' });
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T10:00:00') });
    expect(second.report.accounts[0]).toMatchObject({ notesWaiting: 1, transfersWaiting: 1 });
    expect(notes(second.report.accounts[0])).toMatch(/^1 traspaso\(s\) entre tus cuentas todavía sin el nombre/);

    // Without the read it cannot tell: it counts with the rest, and nothing fails.
    h.activities.failSearch = true;
    const third = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-22T10:00:00') });
    expect(third.report.accounts[0]).toMatchObject({ status: 'ok', notesWaiting: 1, transfersWaiting: 0 });
    expect(notes(third.report.accounts[0])).toMatch(/^1 movimiento\(s\) todavía sin el nombre/);
    expect(notes(third.report.accounts[0])).not.toMatch(/No se pudo/);

    h.activities.failSearch = false;
    const day14 = await runSync({ host: h.host, config, connections: third.connections, now: new Date('2026-12-03T10:00:00') });
    expect(day14.report.accounts[0]).toMatchObject({ notesWithoutName: 1, transfersWithoutName: 1 });
    expect(noticesEs(day14).join()).toMatch(/^1 traspaso\(s\) entre tus cuentas se queda\(n\) sin el nombre/);
  });
});

describe('other movements the bank names later (payroll)', () => {
  const PAYROLL = 'ABONO DE NOMINA POR TRANSFERENCIA // INGRESO POR NÓMINA O PENSIÓN';
  const payroll = (overrides: Parameters<typeof book>[0] = {}) =>
    book({
      entry_reference: 'PAY',
      credit_debit_indicator: 'CRDT',
      booking_date: '2026-11-26',
      remittance_information: [`${PAYROLL} // ACME SEGUROS SOCIEDA`],
      transaction_amount: { amount: '1234.56', currency: 'EUR' },
      ...overrides,
    });
  const named = () =>
    payroll({ debtor: { name: 'ACME SEGUROS SA' }, remittance_information: [`${PAYROLL} // TRF ACME SEGUROS, S.A.`] });
  const notes = (r: { notes?: unknown[] }) => (r.notes ?? []).map((n) => textEs(n as Parameters<typeof textEs>[0])).join(' ');

  beforeEach(() => {
    h.bank.transactions.savings = [];
  });

  it("imports it at once and rewrites the description with what the bank sends when the payer's name arrives", async () => {
    h.bank.transactions.checking = [payroll()];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-26T17:00:00') });
    expect(first.report.accounts[0]).toMatchObject({ imported: 1, notesWaiting: 1 });
    expect(first.connections[0].accounts[0].pendingNotes).toEqual({
      'ref:PAY|2026-11-26|1234.56': { date: '2026-11-26', currency: 'EUR', amount: '1234.56' },
    });

    // A list saved by 1.8.0 marked it as not a card payment: that mark goes.
    const saved = first.connections.map((c) => ({
      ...c,
      accounts: c.accounts.map((a) => ({
        ...a,
        pendingNotes: a.pendingNotes && {
          'ref:PAY|2026-11-26|1234.56': { ...a.pendingNotes['ref:PAY|2026-11-26|1234.56'], kind: 'other' as const },
        },
      })),
    }));
    const second = await runSync({ host: h.host, config, connections: saved, now: new Date('2026-11-27T10:00:00') });
    expect(second.connections[0].accounts[0].pendingNotes?.['ref:PAY|2026-11-26|1234.56']).not.toHaveProperty('kind');

    h.bank.transactions.checking = [named()];
    const third = await runSync({ host: h.host, config, connections: second.connections, now: new Date('2026-11-30T10:00:00') });
    expect(h.activities.updates).toEqual([
      {
        id: 'act-1',
        accountId: 'wf-checking',
        activityType: 'DEPOSIT',
        activityDate: '2026-11-26T00:00:00+00:00',
        currency: 'EUR',
        description: `ACME SEGUROS SA · ${PAYROLL} // TRF ACME SEGUROS, S.A.`,
      },
    ]);
    expect(third.report.accounts[0]).toMatchObject({ notesWritten: 1, notesWaiting: 0 });
    expect(notes(third.report.accounts[0])).toMatch(/1 descripción\(es\) actualizada\(s\) con el nombre delante/);
    expect(third.connections[0].accounts[0].pendingNotes).toBeUndefined();
  });

  it(`leaves it as it is after ${NAME_WAIT_DAYS} days without the name, and says so like a card payment`, async () => {
    h.bank.transactions.checking = [payroll({ booking_date: '2026-11-01' })];
    const { connections: connected } = await connect(h.host);
    const day13 = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-14T10:00:00') });
    expect(day13.report.accounts[0]).toMatchObject({ imported: 1, notesWaiting: 1 });

    const day14 = await runSync({ host: h.host, config, connections: day13.connections, now: new Date('2026-11-15T10:00:00') });
    expect(h.activities.updates).toHaveLength(0);
    expect(day14.report.accounts[0]).toMatchObject({ notesWithoutName: 1, notesWaiting: 0 });
    expect(noticesEs(day14).join()).toMatch(
      /1 movimiento\(s\) se queda\(n\) sin el nombre del comercio, ordenante o beneficiario, porque el banco no lo ha mandado en 14 días: 01\/11\/2026 1234\.56 EUR\./,
    );
    expect(day14.connections[0].accounts[0].pendingNotes).toBeUndefined();
  });

  it('also follows a transfer from another synced account (by IBAN)', async () => {
    h.bank.transactions.checking = [];
    h.bank.transactions.savings = [
      book({ entry_reference: 'S1', credit_debit_indicator: 'CRDT', booking_date: '2026-11-19', debtor_account: { iban: IBAN_CHECKING } }),
    ];
    const { connections: connected } = await connect(h.host);
    const { report, connections } = await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(h.activities.stored.map((r) => r.activityType)).toEqual(['TRANSFER_IN']);
    expect(report.accounts[1]).toMatchObject({ imported: 1, notesWaiting: 1 });
    expect(Object.keys(connections[0].accounts[1].pendingNotes ?? {})).toHaveLength(1);
  });
});

describe('BBVA movements with the time of their reference', () => {
  const REF = '140000070000000000261119183000000000'; // 19/11/2026 18:30:00 UTC
  const asBbva = (connections: ReturnType<typeof mapAll>) =>
    connections.map((c) => ({ ...c, aspsp: { ...c.aspsp, name: 'BBVA' } }));
  const cardPayment = (overrides: Parameters<typeof book>[0] = {}) =>
    book({
      entry_reference: REF,
      booking_date: '2026-11-19',
      remittance_information: ['PAGO CON TARJETA EN SUPERMERCADOS'],
      transaction_amount: { amount: '23.45', currency: 'EUR' },
      ...overrides,
    });

  beforeEach(() => {
    h.bank.transactions.savings = [];
  });

  it('imports it with the time and keeps the time when the name arrives', async () => {
    h.bank.transactions.checking = [cardPayment()];
    const { connections: connected } = await connect(h.host);
    const first = await runSync({ host: h.host, config, connections: asBbva(mapAll(connected)), now: new Date('2026-11-20T10:00:00') });
    expect(h.activities.stored.map((r) => [r.date, r.sourceRecordId])).toEqual([
      ['2026-11-19T19:30:00+01:00', `ref:${REF}|2026-11-19|-23.45`],
    ]);
    expect(first.connections[0].accounts[0].pendingNotes).toEqual({
      [`ref:${REF}|2026-11-19|-23.45`]: {
        date: '2026-11-19',
        currency: 'EUR',
        amount: '23.45',
      },
    });
    expect(first.connections[0].accounts[0].retryFrom).toBe('2026-11-19');

    h.bank.transactions.checking = [cardPayment({ creditor: { name: 'MERCADONA' } })];
    const second = await runSync({ host: h.host, config, connections: first.connections, now: new Date('2026-11-21T10:00:00') });
    expect(second.report.accounts[0]).toMatchObject({ imported: 0, duplicates: 1, notesWritten: 1 });
    expect(h.activities.updates.map((u) => [u.activityDate, u.description])).toEqual([
      // The same moment, as Wealthfolio stores it.
      ['2026-11-19T18:30:00+00:00', 'MERCADONA · PAGO CON TARJETA EN SUPERMERCADOS'],
    ]);
  });

  it('leaves other banks with the bare day', async () => {
    h.bank.transactions.checking = [cardPayment()];
    const { connections: connected } = await connect(h.host);
    await runSync({ host: h.host, config, connections: mapAll(connected), now: new Date('2026-11-20T10:00:00') });
    expect(h.activities.stored.map((r) => r.date)).toEqual(['2026-11-19']);
  });
});

describe('own transfers with the time of both sides', () => {
  // Withdrawal booked 19/11 at 01:40:20 in Spain (00:40:20 UTC).
  const OUT = '140000070000000001261119004020000000';
  const asBbva = (connections: ReturnType<typeof mapAll>) =>
    connections.map((c) => ({ ...c, aspsp: { ...c.aspsp, name: 'BBVA' } }));
  const sync = async (depositRef: string) => {
    h.bank.transactions.checking = [
      book({ entry_reference: OUT, booking_date: '2026-11-19', remittance_information: ['TRASPASO DE FONDOS'], transaction_amount: { amount: '2500.00', currency: 'EUR' } }),
    ];
    h.bank.transactions.savings = [
      book({ entry_reference: depositRef, credit_debit_indicator: 'CRDT', booking_date: '2026-11-19', remittance_information: ['TRANSFERENCIA'], transaction_amount: { amount: '2500.00', currency: 'EUR' } }),
    ];
    const { connections: connected } = await connect(h.host);
    return runSync({ host: h.host, config, connections: asBbva(mapAll(connected)), now: new Date('2026-11-20T10:00:00') });
  };

  it('does not pair a deposit stamped before the withdrawal left', async () => {
    // 00:25:50 in Spain (18/11 23:25:50 UTC): the other side of an earlier transfer.
    const { report } = await sync('140000070000000002261118232550000000');
    expect(report.ownTransfers).toBe(0);
    expect(h.activities.stored.map((r) => [r.activityType, r.date])).toEqual([
      ['WITHDRAWAL', '2026-11-19T01:40:20+01:00'],
      ['DEPOSIT', '2026-11-19T00:25:50+01:00'],
    ]);
  });

  it('pairs it when it arrives after', async () => {
    // 01:55:00 in Spain (00:55:00 UTC).
    const { report } = await sync('140000070000000002261119005500000000');
    expect(report.ownTransfers).toBe(1);
    expect(h.activities.stored.map((r) => r.activityType)).toEqual(['TRANSFER_OUT', 'TRANSFER_IN']);
  });
});

describe('a BBVA movement between midnight and 2:00 in Spain', () => {
  const REF = '140000070000000000261118233000000000'; // 18/11 23:30 UTC = 19/11 00:30 in Spain

  beforeEach(() => {
    h.bank.transactions.savings = [];
  });

  it('gets its time, and its pending note keeps the Spanish day', async () => {
    h.bank.transactions.checking = [
      book({
        entry_reference: REF,
        booking_date: '2026-11-19',
        remittance_information: ['PAGO CON TARJETA EN SUPERMERCADOS'],
        transaction_amount: { amount: '23.45', currency: 'EUR' },
      }),
    ];
    const { connections: connected } = await connect(h.host);
    const bbva = mapAll(connected).map((c) => ({ ...c, aspsp: { ...c.aspsp, name: 'BBVA' } }));
    const first = await runSync({ host: h.host, config, connections: bbva, now: new Date('2026-11-20T10:00:00') });
    expect(h.activities.stored.map((r) => [r.date, r.sourceRecordId])).toEqual([
      ['2026-11-19T00:30:00+01:00', `ref:${REF}|2026-11-19|-23.45`],
    ]);
    expect(first.connections[0].accounts[0].pendingNotes?.[`ref:${REF}|2026-11-19|-23.45`]).toMatchObject({
      date: '2026-11-19',
    });
    expect(first.connections[0].accounts[0].retryFrom).toBe('2026-11-19');
  });
});
