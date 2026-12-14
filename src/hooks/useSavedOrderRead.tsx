import React, { useRef, useState } from 'react';
import { Button } from 'react-bootstrap';
import useTranslation from 'next-translate/useTranslation';
import { workspaceFetcher } from '../utils/workspaceSWR';

// A committed edit can only retry the detail read. Both pages remount on workspace change.
export function useSavedOrderRead(workspaceId: string | null) {
  const { t } = useTranslation('common');
  const [failedId, setFailedId] = useState<number | null>(null);
  const [reading, setReading] = useState(false);
  const generation = useRef(0);

  const readSavedOrder = async (id: number) => {
    if (!workspaceId) return false;
    const current = ++generation.current;
    setReading(true);
    try {
      await workspaceFetcher([`/api/orders/${id}`, workspaceId]);
      if (current === generation.current) setFailedId(null);
      return true;
    } catch {
      if (current === generation.current) setFailedId(id);
      return false;
    } finally {
      if (current === generation.current) setReading(false);
    }
  };

  const savedOrderWarning = failedId !== null && (
    <div className="alert alert-warning d-flex flex-wrap align-items-center gap-2" role="alert">
      <span>#{failedId} · {t('costingSavedReadFailed')}</span>
      <Button variant="outline-secondary" size="sm" disabled={reading} onClick={() => void readSavedOrder(failedId)}>
        {t('tryAgain')}
      </Button>
    </div>
  );

  return { readSavedOrder, savedOrderWarning };
}
