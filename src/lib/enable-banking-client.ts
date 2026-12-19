import type { HostAPI, NetworkResponse } from '@wealthfolio/addon-sdk';
import type {
  EbAccount,
  EbApplication,
  EbAspsp,
  EbAspspsResponse,
  EbBalance,
  EbBalancesResponse,
  EbErrorBody,
  EbSession,
  EbStartAuthResponse,
  EbTransaction,
  EbTransactionsResponse,
} from './eb-types';
import { createEnableBankingJwt } from './jwt';
import { LocalizedError, msg, type Msg } from './messages';

export const API_HOST = 'api.enablebanking.com';
export const API_BASE_URL = `https://${API_HOST}`;

/** Name shown in Wealthfolio's add-on list (manifest `name`), used in instructions. */
export const ADDON_NAME = 'Enable Banking Sync for Wealthfolio';

/** Secret holding the application's private key (PEM). */
export const PRIVATE_KEY_SECRET = 'private-key';
/**
 * Secret holding the current signed JWT. The add-on network broker refuses a
 * raw Authorization header, so the token is stored as a secret and the broker
 * injects it as `Authorization: Bearer <token>` (request.auth.secretKey).
 */
export const JWT_SECRET = 'api-jwt';

const TOKEN_LIFETIME_SECONDS = 3600;
const TOKEN_REFRESH_MARGIN_SECONDS = 300;
/** Several years of an active account fit; a full first download can be long. */
const MAX_TRANSACTION_PAGES = 400;

export type TransactionsStrategy = 'default' | 'longest';

export type EnableBankingHost = Pick<HostAPI, 'network' | 'secrets'>;

/** Code of a request refused because its host is not ticked under "Hosts de red" (SDK 3.14.0). */
const HOST_NOT_APPROVED = 'ADDON_HOST_NOT_APPROVED';

/**
 * A request got no answer from Enable Banking (as opposed to one with an error).
 * Either the add-on was installed or updated without approving
 * api.enablebanking.com under "Hosts de red", which leaves it without internet
 * access, or the connection failed.
 */
export class NetworkBlockedError extends LocalizedError {
  constructor(cause: unknown) {
    const detail = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
    const code =
      cause && typeof cause === 'object' && typeof (cause as { code?: unknown }).code === 'string'
        ? (cause as { code: string }).code
        : undefined;
    super(
      code === HOST_NOT_APPROVED
        ? msg('errors.networkBlocked', { addon: ADDON_NAME })
        : msg('errors.connectionFailed', { detail: [detail, code && `[${code}]`].filter(Boolean).join(' ') || '—' }),
    );
    this.name = 'NetworkBlockedError';
  }
}

/**
 * An error answered by Enable Banking. `message` is the API's own text (in
 * English); `msg` says what it means and what to do, in the user's language.
 */
export class EnableBankingError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly msg: Msg,
    /** The bank consent/session is no longer usable and must be renewed. */
    readonly needsReconnect: boolean,
    /** Enable Banking's ErrorCode, in capitals, or ''. */
    readonly code = '',
  ) {
    super(message);
    this.name = 'EnableBankingError';
  }
}

/**
 * Extra detail of an API error, or '' when it only repeats the message: Enable
 * Banking often sends the same text again inside `detail` (as an object or as
 * its JSON).
 */
function errorDetail(detail: unknown, message: string): string {
  if (detail === undefined || detail === null || detail === '') return '';
  let value = detail;
  if (typeof value === 'string') {
    if (value.trim() === message.trim()) return '';
    try {
      value = JSON.parse(value);
    } catch {
      return detail as string;
    }
  }
  const inner = value && typeof value === 'object' ? (value as { message?: unknown }).message : undefined;
  if (typeof inner === 'string' && inner.trim() === message.trim()) return '';
  return typeof detail === 'string' ? detail : JSON.stringify(detail);
}

export function describeError(status: number, body: EbErrorBody | undefined, raw: string): EnableBankingError {
  const code = body?.error;
  const base = body?.message || raw.slice(0, 300) || `HTTP ${status}`;
  const detail = errorDetail(body?.detail, base);
  const message = [base, detail].filter(Boolean).join(' — ') + (code ? ` [${code}]` : '');
  const errorCode = (code ?? '').toUpperCase();
  const { key, needsReconnect } = explain(status, errorCode, base);
  return new EnableBankingError(message, status, msg(key, { detail: message }), needsReconnect, errorCode);
}

/**
 * What an error answer means. The code decides and then the text, because an
 * answer may come without a code; the status alone misleads: a closed session
 * answers 401, like wrong credentials. Codes:
 * https://enablebanking.com/docs/api/reference/ (ErrorCode).
 */
function explain(status: number, code: string, text: string): { key: string; needsReconnect: boolean } {
  const because = (key: string, needsReconnect = false) => ({ key, needsReconnect });
  if (/SESSION|CONSENT/.test(code) || /^\s*session is (expired|closed|revoked)|no session found/i.test(text)) {
    return because('errors.apiSessionEnded', true);
  }
  if (status === 429 || code.includes('RATE_LIMIT')) return because('errors.apiRateLimited');
  // 403 is also the answer for an application that does not exist or has no access.
  if (status === 401 || (status === 403 && /application/i.test(text))) return because('errors.apiUnauthorized');
  if (/^ASPSP_(ERROR|TIMEOUT)$/.test(code) || /interacting with ASPSP/i.test(text)) {
    return because('errors.apiBankFailed');
  }
  if (status >= 500 || status === 408) return because('errors.apiUnavailable');
  if (status === 403) return because('errors.apiSessionEnded', true);
  return because('errors.apiRejected');
}

interface TokenCache {
  applicationId: string;
  expiresAt: number;
}

let tokenCache: TokenCache | null = null;

/** Lists of banks read in the last hour, by country: the page and the sync share them. */
const bankLists = new Map<string, { readAt: number; banks: EbAspsp[] }>();
const BANK_LIST_LIFETIME_MS = 60 * 60 * 1000;

/** Forget the cached JWT and lists (e.g. after the application id or key changes). */
export function resetTokenCache(): void {
  tokenCache = null;
  bankLists.clear();
}

export interface RequestOptions {
  query?: Record<string, string | undefined>;
  body?: unknown;
  timeoutSecs?: number;
  headers?: Record<string, string>;
}

export class EnableBankingClient {
  constructor(
    private readonly host: EnableBankingHost,
    private readonly applicationId: string,
  ) {
    if (!applicationId.trim()) {
      throw new LocalizedError(msg('errors.missingAppId'));
    }
  }

  private async ensureToken(force = false): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    if (
      !force &&
      tokenCache &&
      tokenCache.applicationId === this.applicationId &&
      tokenCache.expiresAt - TOKEN_REFRESH_MARGIN_SECONDS > now
    ) {
      return;
    }
    const pem = await this.host.secrets.get(PRIVATE_KEY_SECRET);
    if (!pem) {
      throw new LocalizedError(msg('errors.missingKey'));
    }
    const jwt = await createEnableBankingJwt(this.applicationId.trim(), pem, {
      lifetimeSeconds: TOKEN_LIFETIME_SECONDS,
    });
    await this.host.secrets.set(JWT_SECRET, jwt.token);
    tokenCache = { applicationId: this.applicationId, expiresAt: jwt.expiresAt };
  }

  private buildUrl(path: string, query?: Record<string, string | undefined>): string {
    const url = new URL(path, API_BASE_URL);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== '') url.searchParams.set(key, value);
    }
    return url.toString();
  }

  async request<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const send = async (): Promise<NetworkResponse> => {
      const headers: Record<string, string> = { ...options.headers, Accept: 'application/json' };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      try {
        return await this.host.network.request({
          url: this.buildUrl(path, options.query),
          method,
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          auth: { type: 'bearer', secretKey: JWT_SECRET },
          timeoutSecs: options.timeoutSecs ?? 60,
        });
      } catch (error) {
        // Any HTTP answer from Enable Banking, errors included, arrives as a response.
        // A rejection means there was none.
        throw new NetworkBlockedError(error);
      }
    };

    await this.ensureToken();
    let response = await send();
    if (response.status === 401) {
      // The stored token may be stale (e.g. written by an older add-on run).
      await this.ensureToken(true);
      response = await send();
    }

    let parsed: unknown;
    try {
      parsed = response.body ? JSON.parse(response.body) : undefined;
    } catch {
      parsed = undefined;
    }

    if (response.status < 200 || response.status >= 300) {
      throw describeError(response.status, parsed as EbErrorBody | undefined, response.body ?? '');
    }
    return parsed as T;
  }

  getApplication(): Promise<EbApplication> {
    return this.request<EbApplication>('GET', '/application');
  }

  /**
   * Banks of a country that give a person's accounts. Wealthfolio refuses answers
   * over 2 MB, less than the whole list of some countries, so ask only for those.
   */
  async getAspsps(country: string): Promise<EbAspsp[]> {
    const known = bankLists.get(country);
    if (known && Date.now() - known.readAt < BANK_LIST_LIFETIME_MS) return known.banks;
    const response = await this.request<EbAspspsResponse>('GET', '/aspsps', {
      query: { country, psu_type: 'personal', service: 'AIS' },
    });
    const banks = response.aspsps ?? [];
    bankLists.set(country, { readAt: Date.now(), banks });
    return banks;
  }

  startAuthorization(params: {
    aspsp: { name: string; country: string };
    validUntil: Date;
    redirectUrl: string;
    state: string;
    psuType?: 'personal' | 'business';
  }): Promise<EbStartAuthResponse> {
    return this.request<EbStartAuthResponse>('POST', '/auth', {
      body: {
        access: { valid_until: params.validUntil.toISOString() },
        aspsp: params.aspsp,
        state: params.state,
        redirect_url: params.redirectUrl,
        psu_type: params.psuType ?? 'personal',
      },
    });
  }

  createSession(code: string): Promise<EbSession> {
    return this.request<EbSession>('POST', '/sessions', { body: { code } });
  }

  getSession(sessionId: string): Promise<EbSession> {
    return this.request<EbSession>('GET', `/sessions/${encodeURIComponent(sessionId)}`);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.request<unknown>('DELETE', `/sessions/${encodeURIComponent(sessionId)}`);
  }

  getAccountDetails(accountUid: string): Promise<EbAccount> {
    return this.request<EbAccount>('GET', `/accounts/${encodeURIComponent(accountUid)}/details`);
  }

  async getBalances(accountUid: string, headers?: Record<string, string>): Promise<EbBalance[]> {
    const response = await this.request<EbBalancesResponse>(
      'GET',
      `/accounts/${encodeURIComponent(accountUid)}/balances`,
      { headers },
    );
    return response?.balances ?? [];
  }

  /**
   * Fetches every page of transactions for the account.
   *
   * - `default`: exactly date_from..date_to. If the bank does not keep that much
   *   history it answers with an error or, like BBVA, with an empty list.
   * - `longest`: Enable Banking looks for the earliest transaction the bank still
   *   gives and fetches from there (never before date_from); date_to is ignored.
   *   It may cost extra calls to the bank, so use it only when it matters.
   * Every page repeats the same parameters plus the continuation key, as the API
   * requires; an empty page with a key is not the end.
   */
  async getAllTransactions(
    accountUid: string,
    dateFrom: string,
    dateTo?: string,
    options: { strategy?: TransactionsStrategy; headers?: Record<string, string> } = {},
  ): Promise<EbTransaction[]> {
    const strategy = options.strategy ?? 'default';
    const all: EbTransaction[] = [];
    let continuationKey: string | undefined;
    for (let page = 0; page < MAX_TRANSACTION_PAGES; page++) {
      const response = await this.request<EbTransactionsResponse>(
        'GET',
        `/accounts/${encodeURIComponent(accountUid)}/transactions`,
        {
          query: {
            date_from: dateFrom,
            date_to: strategy === 'longest' ? undefined : dateTo,
            strategy: strategy === 'longest' ? 'longest' : undefined,
            continuation_key: continuationKey,
          },
          timeoutSecs: 120,
          headers: options.headers,
        },
      );
      all.push(...(response.transactions ?? []));
      continuationKey = response.continuation_key ?? undefined;
      if (!continuationKey) return all;
    }
    throw new LocalizedError(msg('errors.tooManyPages', { max: MAX_TRANSACTION_PAGES }));
  }
}
