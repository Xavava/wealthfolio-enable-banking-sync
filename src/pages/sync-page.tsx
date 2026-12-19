import { Alert, AlertDescription, AlertTitle, Page, PageContent, PageHeader, Skeleton } from '@wealthfolio/ui';
import { useState } from 'react';
import { ConnectBankCard } from '../components/connect-bank-card';
import { ConnectionsCard } from '../components/connections-card';
import { SettingsCard } from '../components/settings-card';
import { SyncCard } from '../components/sync-card';
import { useText } from '../i18n';
import { isConfigured, useAddonState, useHostApproved } from '../hooks/use-addon-data';
import { ADDON_NAME } from '../lib/enable-banking-client';
import type { BankConnection } from '../lib/state';

export function SyncPage() {
  const { t, errorText } = useText();
  const { data: state, isLoading, error } = useAddonState();
  const hostApproved = useHostApproved();
  const [reconnect, setReconnect] = useState<BankConnection | null>(null);

  return (
    <Page>
      <PageHeader
        heading={t('page.heading')}
        text={t('page.text')}
      />
      <PageContent>
        <div className="space-y-6 pb-10">
          {hostApproved === false && (
            <Alert variant="warning">
              <AlertTitle>{t('page.noInternetTitle')}</AlertTitle>
              <AlertDescription>{t('errors.networkBlocked', { addon: ADDON_NAME })}</AlertDescription>
            </Alert>
          )}
          {isLoading && <Skeleton className="h-40 w-full" />}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{errorText(error)}</AlertDescription>
            </Alert>
          )}
          {state && (
            <>
              {isConfigured(state) && <SyncCard state={state} />}
              {isConfigured(state) && (
                <ConnectionsCard
                  state={state}
                  onReconnect={(connection) => {
                    setReconnect(connection);
                    requestAnimationFrame(() =>
                      document.getElementById('connect-bank')?.scrollIntoView({ behavior: 'smooth' }),
                    );
                  }}
                />
              )}
              {isConfigured(state) && (
                <div id="connect-bank">
                <ConnectBankCard
                  key={reconnect?.sessionId ?? 'new'}
                  state={state}
                  reconnect={reconnect}
                  onReconnectHandled={() => setReconnect(null)}
                />
                </div>
              )}
              <SettingsCard state={state} />
            </>
          )}
        </div>
      </PageContent>
    </Page>
  );
}
