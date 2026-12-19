import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Account, AccountValuation, AddonContext } from '@wealthfolio/addon-sdk';
import { createContext, useContext, useEffect } from 'react';
import { API_HOST, EnableBankingClient, PRIVATE_KEY_SECRET } from '../lib/enable-banking-client';
import type { EbApplication } from '../lib/eb-types';
import { store, type AddonConfig, type BankConnection, type PendingAuthorization, type SyncReport } from '../lib/state';
import { lastDayFromElsewhere } from '../lib/stored-activities';

export const AddonCtx = createContext<AddonContext | null>(null);

export function useAddonCtx(): AddonContext {
  const ctx = useContext(AddonCtx);
  if (!ctx) throw new Error('AddonCtx missing');
  return ctx;
}

export const QK = {
  state: ['enable-banking-sync', 'state'] as const,
  approvedHosts: ['enable-banking-sync', 'approved-hosts'] as const,
  lastDayFromElsewhere: (accountId: string) => ['enable-banking-sync', 'last-day-from-elsewhere', accountId] as const,
  application: (applicationId: string) => ['enable-banking-sync', 'application', applicationId] as const,
  aspsps: (applicationId: string, country: string) =>
    ['enable-banking-sync', 'aspsps', applicationId, country] as const,
  wfAccounts: ['enable-banking-sync', 'wealthfolio-accounts'] as const,
  valuations: ['enable-banking-sync', 'valuations'] as const,
  ui: ['enable-banking-sync', 'ui-cards'] as const,
};

export interface AddonState {
  config: AddonConfig;
  connections: BankConnection[];
  pending: PendingAuthorization | null;
  lastReport: SyncReport | null;
  hasPrivateKey: boolean;
}

export function useAddonState() {
  const ctx = useAddonCtx();
  return useQuery<AddonState>({
    queryKey: QK.state,
    queryFn: async () => {
      const storage = ctx.api.storage;
      const [config, connections, pending, lastReport, key] = await Promise.all([
        store.loadConfig(storage),
        store.loadConnections(storage),
        store.loadPending(storage),
        store.loadLastReport(storage),
        ctx.api.secrets.get(PRIVATE_KEY_SECRET).catch(() => null),
      ]);
      return { config, connections, pending, lastReport, hasPrivateKey: Boolean(key) };
    },
    staleTime: Infinity,
  });
}

export function isConfigured(state?: AddonState): boolean {
  return Boolean(state?.config.applicationId && state.hasPrivateKey);
}

export function useClient(state?: AddonState): EnableBankingClient | null {
  const ctx = useAddonCtx();
  if (!state || !isConfigured(state)) return null;
  return new EnableBankingClient(ctx.api, state.config.applicationId);
}

/**
 * Whether the user ticked Enable Banking's host under "Hosts de red": installing or
 * updating the add-on leaves it unticked. Undefined while it is not known. Saving the
 * approval reloads the add-on, so there is nothing to watch.
 */
export function useHostApproved(): boolean | undefined {
  const ctx = useAddonCtx();
  const query = useQuery<boolean>({
    queryKey: QK.approvedHosts,
    queryFn: async () => (await ctx.api.network.getApprovedHosts()).includes(API_HOST),
    retry: false,
  });
  // If Wealthfolio cannot say, go on as if it were: a refused request explains itself.
  return query.isError ? true : query.data;
}

export function useApplication(state?: AddonState) {
  const client = useClient(state);
  const hostApproved = useHostApproved();
  return useQuery<EbApplication>({
    queryKey: QK.application(state?.config.applicationId ?? ''),
    queryFn: () => client!.getApplication(),
    enabled: Boolean(client) && hostApproved === true,
    retry: false,
    staleTime: 10 * 60 * 1000,
  });
}

export function useWealthfolioAccounts() {
  const ctx = useAddonCtx();
  return useQuery<Account[]>({
    queryKey: QK.wfAccounts,
    queryFn: () => ctx.api.accounts.getAll(),
    staleTime: 60 * 1000,
  });
}

/**
 * Day of the newest activity of a Wealthfolio account that did not come from this
 * add-on, to suggest a start date.
 */
export function useLastDayFromElsewhere(accountId: string) {
  const ctx = useAddonCtx();
  return useQuery<string | null>({
    queryKey: QK.lastDayFromElsewhere(accountId),
    queryFn: () => lastDayFromElsewhere(ctx.api.activities, accountId),
    retry: false,
  });
}

/**
 * Latest Wealthfolio valuation (cash balance) of the given accounts, refreshed
 * whenever Wealthfolio finishes recalculating the portfolio after an import.
 */
export function useValuations(accountIds: string[]) {
  const ctx = useAddonCtx();
  const queryClient = useQueryClient();
  const ids = [...new Set(accountIds)].sort();

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    ctx.api.events.portfolio
      .onUpdateComplete(() => {
        void queryClient.invalidateQueries({ queryKey: QK.valuations });
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [ctx, queryClient]);

  return useQuery<Map<string, AccountValuation>>({
    queryKey: [...QK.valuations, ids],
    queryFn: async () => {
      const list = await ctx.api.portfolio.getLatestValuations(ids);
      return new Map(list.map((v) => [v.accountId, v]));
    },
    enabled: ids.length > 0,
    staleTime: 30 * 1000,
    retry: false,
  });
}

/**
 * Changes the saved connections. `change` gets them as they are at that moment, not as
 * they were when the page was drawn: a sync can end, or the user can choose another
 * account, while something else is under way.
 */
export function useUpdateConnections() {
  const ctx = useAddonCtx();
  const queryClient = useQueryClient();
  return async (change: (current: BankConnection[]) => BankConnection[]) => {
    const storage = ctx.api.storage;
    const cached = queryClient.getQueryData<AddonState>(QK.state)?.connections;
    const connections = change(cached ?? (await store.loadConnections(storage)));
    // The page first, so that the next change starts from this one.
    queryClient.setQueryData<AddonState>(QK.state, (old) => (old ? { ...old, connections } : old));
    try {
      await store.saveConnections(storage, connections);
    } catch (error) {
      await queryClient.invalidateQueries({ queryKey: QK.state });
      throw error;
    }
  };
}
