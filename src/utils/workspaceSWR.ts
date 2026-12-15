import { mutate } from 'swr';
import fetcher from './fetcher';

export type WorkspaceSWRKey = [string, string];

export const workspaceKey = (
  endpoint: string,
  workspaceId?: string | null,
  enabled = true
): WorkspaceSWRKey | null => {
  if (!enabled || !workspaceId) return null;
  return [endpoint, workspaceId];
};

export const workspaceFetcher = ([endpoint, workspaceId]: WorkspaceSWRKey) => fetcher(endpoint, {
  headers: { 'X-Workspace-ID': workspaceId },
});

// Capture the workspace at write time. SWR drops pending request deduplication
// even for inactive keys, so returning to the dashboard triggers a fresh read.
export const refreshOrderViews = (workspaceId: string | null) => {
  if (!workspaceId) return;
  return Promise.allSettled(
    ['/api/orders', '/api/dashboard', '/api/dashboard/profit', '/api/dashboard/production-profit'].map(endpoint =>
      mutate(workspaceKey(endpoint, workspaceId))
    )
  );
};
