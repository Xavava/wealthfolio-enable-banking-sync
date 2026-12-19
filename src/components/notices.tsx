import { Button } from '@wealthfolio/ui';
import { X } from 'lucide-react';
import { useText } from '../i18n';
import type { Notice } from '../lib/state';

/** What earlier syncs said only once, until the user closes it. */
export function Notices({ notices, onClose }: { notices: Notice[]; onClose: (ids: string[]) => void }) {
  const { t, render, formatWhen } = useText();
  if (notices.length === 0) return null;
  return (
    <div className="rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{t('syncCard.noticesTitle', { n: notices.length })}</span>
        {notices.length > 1 && (
          <Button size="sm" variant="ghost" onClick={() => onClose(notices.map((notice) => notice.id))}>
            {t('syncCard.closeNotices')}
          </Button>
        )}
      </div>
      <ul className="mt-1 divide-y">
        {notices.map((notice) => (
          <li key={notice.id} className="flex items-start justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="text-muted-foreground text-xs">
                {notice.account} · {formatWhen(notice.at)}
              </div>
              <div>{render(notice.text)}</div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('syncCard.closeNotice')}
              title={t('syncCard.closeNotice')}
              onClick={() => onClose([notice.id])}
            >
              <X className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
