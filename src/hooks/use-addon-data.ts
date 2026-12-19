import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Account, AccountValuation, AddonContext } from '@wealthfolio/addon-sdk';
import { createContext, useContext, useEffect } from 'react';
import { API_HOST, EnableBankingClient, PRIVATE_KEY_SECRET } from '../lib/enable-banking-client';
import type { EbApplication, EbAspsp } from '../lib/eb-types';
import {
  store,
  type AddonConfig,
  type BankConnection,
  type Notice,
  type PendingAuthorization,
  type SyncReport,
} from '../lib/state';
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
  notices: Notice[];
  hasPrivateKey: boolean;
}

export function useAddonState() {
  const ctx = useAddonCtx();
  return useQuery<AddonState>({
    queryKey: QK.state,
    queryFn: async () => {
      const storage = ctx.api.storage;
      const [config, connections, pending, lastReport, notices, key] = await Promise.all([
        store.loadConfig(storage),
        store.loadConnections(storage),
        store.loadPending(storage),
        store.loadLastReport(storage),
        store.loadNotices(storage),
        ctx.api.secrets.get(PRIVATE_KEY_SECRET).catch(() => null),
      ]);
      return { config, connections, pending, lastReport, notices, hasPrivateKey: Boolean(key) };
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

/** Banks of a country, by name. */
export function useBanks(state: AddonState, country: string) {
  const client = useClient(state);
  const hostApproved = useHostApproved();
  return useQuery<EbAspsp[]>({
    queryKey: QK.aspsps(state.config.applicationId, country),
    queryFn: async () => {
      const list = await client!.getAspsps(country);
      return list
        .filter((a) => !a.psu_types || a.psu_types.includes('personal'))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    enabled: Boolean(client) && hostApproved === true,
    staleTime: 60 * 60 * 1000,
    retry: false,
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

const SAVED = {
  connections: { load: store.loadConnections, save: store.saveConnections },
  notices: { load: store.loadNotices, save: store.saveNotices },
};

/**
 * Changes a saved list. `change` gets it as it is at that moment, not as it was when the
 * page was drawn: a sync can end, or the user can choose another account, while
 * something else is under way.
 */
function useUpdateSaved<T>(key: keyof typeof SAVED) {
  const { storage } = useAddonCtx().api;
  const queryClient = useQueryClient();
  const { load, save } = SAVED[key] as unknown as {
    load: (s: typeof storage) => Promise<T[]>;
    save: (s: typeof storage, value: T[]) => Promise<void>;
  };
  return async (change: (current: T[]) => T[]) => {
    const cached = queryClient.getQueryData<AddonState>(QK.state)?.[key] as T[] | undefined;
    const value = change(cached ?? (await load(storage)));
    // The page first, so that the next change starts from this one.
    queryClient.setQueryData<AddonState>(QK.state, (old) => (old ? { ...old, [key]: value } : old));
    try {
      await save(storage, value);
    } catch (error) {
      await queryClient.invalidateQueries({ queryKey: QK.state });
      throw error;
    }
  };
}

export const useUpdateConnections = () => useUpdateSaved<BankConnection>('connections');
export const useUpdateNotices = () => useUpdateSaved<Notice>('notices');
