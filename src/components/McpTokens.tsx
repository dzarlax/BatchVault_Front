import { useCallback, useEffect, useRef, useState } from 'react';
import useTranslation from 'next-translate/useTranslation';
import { Alert, Button, Form } from 'react-bootstrap';
import { FaKey } from 'react-icons/fa';
import SelectDropdown from './SelectDropdown';
import fetcher from '../utils/fetcher';
import { useWorkspace } from '../utils/workspaceContext';

interface McpToken {
  id: number;
  name: string;
  workspace_name: string;
  has_access: boolean;
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
}

const path = '/api/profile/mcp-tokens';
const lifetimes = [90, 365, 0];

const McpTokens = () => {
  const { t, lang } = useTranslation('common');
  const { workspaces, selectedWorkspaceId } = useWorkspace();
  const [state, setState] = useState<'hidden' | 'ready' | 'failed'>('hidden');
  const [tokens, setTokens] = useState<McpToken[]>([]);
  const [name, setName] = useState('');
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [days, setDays] = useState(lifetimes[0]);
  const [secret, setSecret] = useState<{ id: number; value: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const secretRef = useRef<HTMLInputElement>(null);

  const load = useCallback((signal?: AbortSignal) => {
    fetcher(path, { signal, ignoreForbiddenAuthError: true }).then((data) => {
      setTokens(Array.isArray(data?.tokens) ? data.tokens : []);
      setState(data?.enabled ? 'ready' : 'hidden');
    }).catch((err: any) => {
      // An older server has no such endpoint.
      if (!signal?.aborted) setState(err?.status === 404 ? 'hidden' : 'failed');
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (state === 'hidden') return null;

  const locale = lang === 'rs' ? 'sr-Latn-RS' : lang;
  const date = (value: string) => new Date(value).toLocaleDateString(locale);
  const workspaceOptions = workspaces.map((workspace) => ({ value: String(workspace.id), label: workspace.name }));
  const lifetimeOptions = lifetimes.map((value) => ({ value, label: value ? t('mcpTokenDays', { count: value }) : t('mcpTokenNoExpiry') }));
  const chosenWorkspace = workspaceId || selectedWorkspaceId;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err: any) {
      setError(t(err?.code === 'too_many_tokens' ? 'mcpTokenLimit' : err?.status === 403 ? 'mcpTokenDenied' : 'mcpTokenFailed'));
    } finally {
      setBusy(false);
    }
  };

  const create = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !chosenWorkspace) return;
    void run(async () => {
      const { token, ...row } = await fetcher(path, {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), workspace_id: Number(chosenWorkspace), expires_in_days: days }),
        ignoreForbiddenAuthError: true,
      });
      setTokens((current) => [row, ...current]);
      setSecret({ id: row.id, value: token });
      setCopied(false);
      setName('');
    });
  };

  const revoke = (token: McpToken) => {
    if (!window.confirm(t('mcpTokenRevokeConfirm', { name: token.name }))) return;
    void run(async () => {
      try {
        await fetcher(`${path}/${token.id}`, { method: 'DELETE', ignoreForbiddenAuthError: true });
      } catch (err: any) {
        // Already revoked elsewhere.
        if (err?.status !== 404) throw err;
      }
      setSecret((current) => (current?.id === token.id ? null : current));
      setTokens((current) => current.filter(({ id }) => id !== token.id));
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret?.value || '');
      setCopied(true);
    } catch {
      secretRef.current?.select();
    }
  };

  return (
    <section className="profile-card mcp-tokens" aria-labelledby="mcp-tokens-title">
      <div className="profile-card-header">
        <h5 className="profile-card-title" id="mcp-tokens-title"><FaKey className="me-2" />{t('mcpTokens')}</h5>
      </div>
      {state === 'failed' ? (
        <div className="profile-card-body">
          <Alert variant="danger">{t('mcpTokensLoadFailed')}</Alert>
          <Button variant="outline-secondary" onClick={() => load()}>{t('tryAgain')}</Button>
        </div>
      ) : (
      <div className="profile-card-body">
        <p>{t('mcpTokensDescription')}</p>

        {secret && (
          <Alert variant="success">
            <Form.Label htmlFor="mcp-token-secret">{t('mcpTokenCopyNow')}</Form.Label>
            <Form.Control id="mcp-token-secret" ref={secretRef} readOnly value={secret.value} className="font-monospace" onFocus={(e) => e.target.select()} />
            <div className="d-flex flex-wrap gap-2 mt-3">
              <Button size="sm" onClick={copy}>{copied ? t('mcpTokenCopied') : t('mcpTokenCopy')}</Button>
              <Button size="sm" variant="outline-secondary" onClick={() => setSecret(null)}>{t('close')}</Button>
            </div>
          </Alert>
        )}
        {error && <Alert variant="danger">{error}</Alert>}

        {tokens.length === 0 ? <p className="text-tertiary">{t('mcpTokensEmpty')}</p> : (
          <ul className="list-unstyled mb-4">
            {tokens.map((token) => (
              <li key={token.id} className="profile-info-item d-flex justify-content-between align-items-center gap-3">
                <div className="info-value">
                  <div className="fw-semibold">{token.name}</div>
                  <small className="text-tertiary">
                    {[
                      token.has_access ? token.workspace_name : t('mcpTokenNoAccess'),
                      token.expires_at ? t(new Date(token.expires_at) <= new Date() ? 'mcpTokenExpired' : 'mcpTokenExpires', { date: date(token.expires_at) }) : t('mcpTokenNoExpiry'),
                      token.last_used_at ? t('mcpTokenLastUsed', { date: date(token.last_used_at) }) : t('mcpTokenNeverUsed'),
                    ].join(' · ')}
                  </small>
                </div>
                <Button size="sm" variant="outline-danger" className="flex-shrink-0" disabled={busy} aria-label={`${t('mcpTokenRevoke')}: ${token.name}`} onClick={() => revoke(token)}>
                  {t('mcpTokenRevoke')}
                </Button>
              </li>
            ))}
          </ul>
        )}

        <Form onSubmit={create}>
          <div className="mcp-tokens-form">
            <Form.Group controlId="mcp-token-name">
              <Form.Label>{t('mcpTokenName')}</Form.Label>
              <Form.Control value={name} maxLength={100} required placeholder={t('mcpTokenNamePlaceholder')} onChange={(e) => setName(e.target.value)} />
            </Form.Group>
            <SelectDropdown
              label={t('workspace')}
              options={workspaceOptions}
              value={workspaceOptions.find(({ value }) => value === String(chosenWorkspace)) || null}
              onChange={(option: { value: string } | null) => setWorkspaceId(option?.value || null)}
              isClearable={false}
            />
            <SelectDropdown
              label={t('mcpTokenLifetime')}
              options={lifetimeOptions}
              value={lifetimeOptions.find(({ value }) => value === days)}
              onChange={(option: { value: number } | null) => setDays(option?.value ?? lifetimes[0])}
              isClearable={false}
              isSearchable={false}
            />
          </div>
          <Button type="submit" className="mt-3" disabled={busy || !name.trim() || !chosenWorkspace}>{t('mcpTokenCreate')}</Button>
        </Form>
      </div>
      )}
    </section>
  );
};

export default McpTokens;
