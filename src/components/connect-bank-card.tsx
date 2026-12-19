import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  AlertDescription,
  Button,
  Input,
} from '@wealthfolio/ui';
import { Landmark, LoaderCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  addConnection,
  completeBankAuthorization,
  connectionName,
  maxConsentDays,
  startBankAuthorization,
} from '../lib/connect';
import { NetworkBlockedError } from '../lib/enable-banking-client';
import { addDays, sameBank, store, toIsoDate, type BankConnection } from '../lib/state';
import {
  QK,
  useAddonCtx,
  useApplication,
  useBanks,
  useClient,
  useUpdateConnections,
  type AddonState,
} from '../hooks/use-addon-data';
import { useText } from '../i18n';
import { CollapsibleCard } from './collapsible-card';
import { CopyField, Field, NativeSelect } from './ui-bits';

const PSD2_COUNTRIES = [
  'ES', 'PT', 'FR', 'IT', 'DE', 'NL', 'BE', 'LU', 'IE', 'AT', 'FI', 'SE', 'DK', 'NO', 'IS',
  'EE', 'LV', 'LT', 'PL', 'CZ', 'SK', 'SI', 'HR', 'HU', 'RO', 'BG', 'GR', 'CY', 'MT', 'LI', 'GB',
];

function regionNamesFor(language: string): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([language], { type: 'region' });
  } catch {
    return null;
  }
}

export const DEFAULT_HISTORY_DAYS = 90;

export function ConnectBankCard({
  state,
  reconnect,
  onReconnectHandled,
}: {
  state: AddonState;
  /** Connection to renew, if any. */
  reconnect?: BankConnection | null;
  onReconnectHandled?: () => void;
}) {
  const ctx = useAddonCtx();
  const { t, rich, language, errorText } = useText();
  const regionNames = useMemo(() => regionNamesFor(language), [language]);
  const queryClient = useQueryClient();
  const client = useClient(state);
  const application = useApplication(state);
  const updateConnections = useUpdateConnections();

  const [country, setCountry] = useState(state.config.country || 'ES');
  const [filter, setFilter] = useState('');
  const [bankName, setBankName] = useState('');
  const [consentDays, setConsentDays] = useState(90);
  const [redirectUrl, setRedirectUrl] = useState(state.config.redirectUrl ?? '');
  const [redirectInput, setRedirectInput] = useState('');
  const [busy, setBusy] = useState<'start' | 'complete' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const redirectUrls = application.data?.redirect_urls ?? [];
  useEffect(() => {
    if (!redirectUrl && redirectUrls.length > 0) setRedirectUrl(redirectUrls[0]);
  }, [redirectUrl, redirectUrls]);

  useEffect(() => {
    if (reconnect) {
      setCountry(reconnect.aspsp.country);
      setBankName(reconnect.aspsp.name);
      setFilter('');
    }
  }, [reconnect]);

  const aspsps = useBanks(state, country);
  // Wealthfolio did not let the list through: it may be too long, in any country.
  const byHand = aspsps.error instanceof NetworkBlockedError;

  const visibleBanks = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const list = aspsps.data ?? [];
    return term ? list.filter((a) => a.name.toLowerCase().includes(term)) : list;
  }, [aspsps.data, filter]);

  const selectedBank = aspsps.data?.find((a) => a.name === bankName);
  const bank = byHand && bankName.trim() ? { name: bankName.trim(), country } : selectedBank;
  const maxDays = maxConsentDays(selectedBank);
  useEffect(() => {
    setConsentDays(Math.min(maxDays, 180));
  }, [maxDays]);

  const pending = state.pending;

  const start = async () => {
    if (!client || !bank) return;
    setError(null);
    setBusy('start');
    try {
      const authorization = await startBankAuthorization(client, {
        aspsp: { name: bank.name, country: bank.country },
        consentDays: Math.max(1, Math.min(consentDays, maxDays)),
        redirectUrl,
        renews: reconnect && sameBank(reconnect.aspsp, bank) ? reconnect.sessionId : undefined,
      });
      await store.savePending(ctx.api.storage, authorization);
      await store.saveConfig(ctx.api.storage, { ...state.config, country, redirectUrl });
      setRedirectInput('');
      await queryClient.invalidateQueries({ queryKey: QK.state });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const complete = async () => {
    if (!client || !pending) return;
    setError(null);
    setBusy('complete');
    try {
      const defaultSyncFrom = addDays(toIsoDate(new Date()), -DEFAULT_HISTORY_DAYS);
      const added = await completeBankAuthorization(client, pending, redirectInput, defaultSyncFrom);
      let result!: ReturnType<typeof addConnection>;
      await updateConnections((current) => {
        result = addConnection(current, added, pending.renews);
        return result.connections;
      });
      const { replaced, connection, connections } = result;
      await store.clearPending(ctx.api.storage);
      if (replaced && replaced.sessionId !== added.sessionId) {
        // Best effort: revoke the superseded session.
        client.deleteSession(replaced.sessionId).catch(() => undefined);
      }
      await queryClient.invalidateQueries({ queryKey: QK.state });
      setRedirectInput('');
      onReconnectHandled?.();
      const name = connectionName(connection, connections);
      if (pending.renews && replaced?.sessionId !== pending.renews) ctx.api.toast.warning(t('connect.otherLoginToast', { bank: name }));
      else ctx.api.toast.success(t('connect.connectedToast', { bank: name, n: added.accounts.length }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const cancelPending = async () => {
    await store.clearPending(ctx.api.storage);
    setRedirectInput('');
    setError(null);
    await queryClient.invalidateQueries({ queryKey: QK.state });
  };

  return (
    <CollapsibleCard
      id="connect"
      icon={<Landmark className="size-4" />}
      title={
        reconnect
          ? t('connect.titleRenew', { bank: connectionName(reconnect, state.connections) })
          : t('connect.titleNew')
      }
      description={t('connect.description')}
      defaultOpen={state.connections.length === 0}
      attention={Boolean(pending || reconnect)}
      contentClassName="space-y-4"
    >
        {!pending && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('connect.country')}>
                <NativeSelect value={country} onChange={(e) => { setCountry(e.target.value); setBankName(''); }}>
                  {PSD2_COUNTRIES.map((code) => (
                    <option key={code} value={code}>
                      {regionNames?.of(code) ?? code}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={t('connect.search')}>
                <Input placeholder={t('connect.searchPlaceholder')} value={filter} onChange={(e) => setFilter(e.target.value)} />
              </Field>
            </div>

            <Field label={t('connect.bank')}>
              {aspsps.isLoading ? (
                <div className="text-muted-foreground flex items-center gap-2 text-sm">
                  <LoaderCircle className="size-4 animate-spin" /> {t('connect.loadingBanks')}
                </div>
              ) : byHand ? (
                <div className="space-y-2">
                  <Alert variant="warning">
                    <AlertDescription>{t('connect.listFailed')}</AlertDescription>
                  </Alert>
                  <Input
                    aria-label={t('connect.bank')}
                    placeholder={t('connect.bankByHand')}
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                  />
                </div>
              ) : aspsps.isError ? (
                <Alert variant="destructive">
                  <AlertDescription>{errorText(aspsps.error)}</AlertDescription>
                </Alert>
              ) : (
                <NativeSelect value={bankName} onChange={(e) => setBankName(e.target.value)} size={Math.min(8, Math.max(3, visibleBanks.length))} className="h-auto py-1">
                  {visibleBanks.map((bank) => (
                    <option key={`${bank.country}-${bank.name}`} value={bank.name}>
                      {bank.name}
                      {bank.beta ? ' (beta)' : ''}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('connect.consentDays')} hint={selectedBank ? t('connect.consentMax', { n: maxDays }) : undefined}>
                <Input
                  type="number"
                  min={1}
                  max={maxDays}
                  value={consentDays}
                  onChange={(e) => setConsentDays(Number(e.target.value) || 1)}
                />
              </Field>
              <Field label={t('connect.redirect')} hint={t('connect.redirectHint')}>
                {redirectUrls.length > 0 ? (
                  <NativeSelect value={redirectUrl} onChange={(e) => setRedirectUrl(e.target.value)}>
                    {redirectUrls.map((url) => (
                      <option key={url} value={url}>
                        {url}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input value={redirectUrl} placeholder="https://localhost/callback" onChange={(e) => setRedirectUrl(e.target.value)} />
                )}
              </Field>
            </div>

            <Button onClick={start} disabled={!bank || !redirectUrl || busy !== null}>
              {busy === 'start' && <LoaderCircle className="size-4 animate-spin" />}
              {t('connect.generate')}
            </Button>
          </>
        )}

        {pending && (
          <div className="space-y-4">
            <ol className="list-decimal space-y-3 ps-5 text-sm">
              <li>
                {rich('connect.step1', { bank: <b>{pending.aspsp.name}</b> })}
                <div className="mt-2">
                  <CopyField value={pending.url} />
                </div>
              </li>
              <li>
                {rich('connect.step2', {
                  url: <span className="font-mono">{pending.redirectUrl}</span>,
                  code: <span className="font-mono">?code=…</span>,
                })}
              </li>
              <li>
                {t('connect.step3')}
                <div className="mt-2 flex gap-2">
                  <Input
                    placeholder={`${pending.redirectUrl}?state=…&code=…`}
                    value={redirectInput}
                    onChange={(e) => setRedirectInput(e.target.value)}
                    className="font-mono text-xs"
                  />
                  <Button onClick={complete} disabled={!redirectInput.trim() || busy !== null}>
                    {busy === 'complete' && <LoaderCircle className="size-4 animate-spin" />}
                    {t('connect.complete')}
                  </Button>
                </div>
              </li>
            </ol>
            <Button variant="ghost" size="sm" onClick={cancelPending} disabled={busy !== null}>
              {t('common.cancel')}
            </Button>
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
    </CollapsibleCard>
  );
}
