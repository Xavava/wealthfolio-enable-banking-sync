import { describe, expect, it } from 'vitest';
import { describeError } from '../src/lib/enable-banking-client';
import { errorEs } from './i18n';

const RATE_LIMIT = '[HUB046] Allowed number of accesses exceeded for consent.';

describe('Enable Banking error messages', () => {
  it('shows the API message once when the detail repeats it', () => {
    const body = {
      message: RATE_LIMIT,
      error: 'ASPSP_RATE_LIMIT_EXCEEDED',
      detail: { message: RATE_LIMIT, error_name: 'RateLimitException', error_data: {} },
    };
    const error = describeError(429, body, JSON.stringify(body));
    expect(error.message).toBe(`${RATE_LIMIT} [ASPSP_RATE_LIMIT_EXCEEDED]`);
    expect(errorEs(error)).toBe(
      `El banco limita el número de consultas diarias (PSD2 permite unas 4 consultas automáticas al día por cuenta). Inténtalo más tarde. (Detalle: ${RATE_LIMIT} [ASPSP_RATE_LIMIT_EXCEEDED])`,
    );
  });

  it('also when the repeated detail comes as JSON text or plain text', () => {
    const asJson = JSON.stringify({ message: RATE_LIMIT, error_name: 'RateLimitException' });
    expect(describeError(500, { message: RATE_LIMIT, detail: asJson }, '').message).toBe(RATE_LIMIT);
    expect(describeError(500, { message: RATE_LIMIT, detail: ` ${RATE_LIMIT} ` }, '').message).toBe(RATE_LIMIT);
  });

  it('keeps a detail that adds information', () => {
    expect(describeError(422, { message: 'Validation error', detail: 'date_from is too old' }, '').message).toBe(
      'Validation error — date_from is too old',
    );
    expect(describeError(422, { message: 'Validation error', detail: [{ loc: ['date_from'] }] }, '').message).toBe(
      'Validation error — [{"loc":["date_from"]}]',
    );
  });

  it.each([
    // A closed session answers 401 like wrong credentials, with the code or without it.
    [401, { message: 'Session is expired', error: 'EXPIRED_SESSION' }, /consentimiento de este banco ya no vale.*«Renovar»/, true],
    [401, { message: 'Session is closed' }, /consentimiento de este banco ya no vale/, true],
    [404, { message: 'No session found matching provided id', error: 'SESSION_DOES_NOT_EXIST' }, /consentimiento de este banco ya no vale/, true],
    [401, { message: 'Invalid JWT', error: 'UNAUTHORIZED_ACCESS' }, /no ha aceptado las credenciales/, false],
    [403, { message: 'Application does not exist' }, /no ha aceptado las credenciales/, false],
    [403, { message: 'Forbidden' }, /consentimiento de este banco ya no vale/, true],
    [500, { message: 'Internal server error', error: 'ASPSP_ERROR' }, /^El banco no ha respondido/, false],
    [408, { message: 'Timeout interacting with ASPSP' }, /^El banco no ha respondido/, false],
    [503, undefined, /^Enable Banking no está disponible/, false],
    [422, { message: 'Wrong transactions period requested' }, /^Enable Banking ha rechazado la petición: Wrong/, false],
    [400, { message: 'Authorization code is expired', error: 'EXPIRED_AUTHORIZATION_CODE' }, /^Enable Banking ha rechazado la petición/, false],
  ])('says what a %i %j means, and whether renewing solves it', (status, body, text, needsReconnect) => {
    const error = describeError(status, body, '');
    expect(errorEs(error)).toMatch(text);
    expect(errorEs(error)).toContain(body?.message ?? `HTTP ${status}`);
    expect(error.needsReconnect).toBe(needsReconnect);
  });
});
