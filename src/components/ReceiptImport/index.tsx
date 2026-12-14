import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal } from 'react-bootstrap';
import { FaReceipt } from 'react-icons/fa';
import useTranslation from 'next-translate/useTranslation';
import useSWR from 'swr';
import { WorkspaceIngredient } from '../../types/api';
import { workspaceFetcher, workspaceKey } from '../../utils/workspaceSWR';
import { invalidateCosting } from '../../utils/costing';
import {
  asSelection, Draft, Group, initialDraft, positive, Preview, Quote, receiptAPI, receiptEndpoint, Summary
} from '../../utils/receiptImports';
import Match, { ready } from './Match';
import Reader from './Reader';
import styles from './receipt.module.css';

type Props = { workspace: string; ingredients: WorkspaceIngredient[]; onManual: () => void };
type Stage = 'read' | 'select' | 'match' | 'review' | 'done';

export default function ReceiptImport(props: Props) {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const { data } = useSWR(workspaceKey(receiptEndpoint + '/capabilities', props.workspace), workspaceFetcher, {
    shouldRetryOnError: false,
  });
  if (!data?.enabled || data.version !== 1 || data.currency !== 'RSD') return null;
  return <>
    <Button variant="outline-primary" onClick={() => setOpen(true)}>
      <FaReceipt className="me-2" />{t('receiptImport')}
    </Button>
    {open && <Wizard {...props} close={() => setOpen(false)} />}
  </>;
}

function Wizard({ workspace, ingredients, onManual, close }: Props & { close: () => void }) {
  const { t, lang } = useTranslation('common');
  const active = ingredients.filter(i => i.active && i.ingredient);
  const [stage, setStage] = useState<Stage>('read');
  const [preview, setPreview] = useState<Preview>();
  const [quote, setQuote] = useState<Quote>();
  const [summary, setSummary] = useState<Summary>();
  const [duplicate, setDuplicate] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [pending, setPending] = useState('');
  const retryCount = useRef(0);
  const current = useRef<AbortController>();
  const abandoned = useRef<string>();
  const confirming = useRef(false);
  const operationKey = useRef('');
  const body = useRef<HTMLDivElement>(null);
  const locale = lang === 'rs' ? 'sr-Latn-RS' : lang;
  const currency = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (minor: number) => currency.format(minor / 100) + ' RSD';
  const ticket = summary || preview;
  const selected = drafts.filter(d => d.selected);
  const group = (d: Draft) => preview.groups.find(g => g.id === d.group_id);
  const known = (g: Group) => g.mapping && active.some(i => i.ingredient_id === g.mapping.ingredient_id);
  const subtotal = selected.reduce((sum, d) => {
    const g = group(d);
    const q = Number(positive(d.selected_quantity));
    return sum + (q > 0 && q <= Number(g.quantity) ? Math.round(g.total_minor * q / Number(g.quantity)) : 0);
  }, 0);
  const patch = (id: string, update: Partial<Draft>) => {
    setDrafts(list => list.map(d => d.group_id === id ? { ...d, ...update } : d));
    setIssue('');
  };

  useEffect(() => () => {
    current.current?.abort();
    if (abandoned.current && !confirming.current) {
      void receiptAPI(workspace, new AbortController().signal).cancel(abandoned.current).catch(() => {});
    }
  }, [workspace]);

  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [stage]);

  const finish = (data: Summary, existing: boolean) => {
    abandoned.current = undefined;
    setSummary(data);
    setDuplicate(existing);
    setStage('done');
    setPreview(undefined);
    setDrafts([]);
    setQuote(undefined);
    setUncertain(false);
    void invalidateCosting(workspace).catch(() => setIssue('receiptRefresh'));
  };

  const run = async (action: (api: ReturnType<typeof receiptAPI>) => Promise<void>) => {
    if (current.current) return;
    setBusy(true);
    setIssue('');
    const controller = new AbortController();
    current.current = controller;
    const api = receiptAPI(workspace, controller.signal);
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      await action(api);
    } catch (err: any) {
      if (err.status === 401 || err.status === 403) return close();
      if (err.status && err.status < 500) confirming.current = false;
      if (err.status === 409 && err.import_id) {
        try { finish(await api.summary(err.import_id), true); }
        catch { setIssue('receiptRefresh'); }
      } else if (err.status === 410) {
        setIssue('receiptExpired');
        setUncertain(false);
      } else if (err.status === 409) {
        setIssue('receiptStale');
        setUncertain(false);
      } else if (stage === 'review' && (!err.status || err.status >= 500)) {
        setUncertain(true);
        setIssue('receiptUncertain');
      } else if (err.status === 429) setIssue('receiptLimit');
      else if (err.status === 422 || err.status === 400) setIssue(stage === 'read' ? 'receiptInvalid' : 'receiptAllocation');
      else setIssue('receiptError');
    } finally {
      clearTimeout(timer);
      current.current = undefined;
      setBusy(false);
    }
  };

  const read = (url: string, retry = false) => void run(async api => {
    if (!retry) retryCount.current = 0;
    setPending('');
    const data = await api.preview(url);
    if ('code' in data) {
      setPending(url);
      return;
    }
    if ('import_id' in data) return finish(await api.summary(data.import_id), true);
    abandoned.current = data.preview_id;
    const ids = new Set(active.map(i => i.ingredient_id));
    const rows = data.groups.map(g => initialDraft(g, ids));
    setDrafts(rows);
    setExpanded(!rows.some(d => d.selected));
    setPreview(data);
    setStage('select');
  });

  useEffect(() => {
    if (!pending || retryCount.current > 0) return;
    const timer = setTimeout(() => {
      retryCount.current += 1;
      read(pending, true);
    }, 30000);
    return () => clearTimeout(timer);
  }, [pending]);

  const back = () => {
    setIssue('');
    setQuote(undefined);
    operationKey.current = '';
    confirming.current = false;
    setStage(stage === 'match' ? 'select' : 'match');
  };

  const next = () => {
    if (stage === 'select') return setStage('match');
    if (stage === 'match') return void run(async api => {
      const q = await api.quote(preview.preview_id, selected.map(asSelection));
      operationKey.current = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
      setQuote(q);
      setStage('review');
    });
    if (stage === 'review') void run(async api => {
      confirming.current = true;
      const result = await api.confirm(quote.quote_id, operationKey.current);
      finish(result, false);
    });
  };

  const rate = (amount: number, qty: number, unit: string) => {
    const [multiplier, label]: [number, string] = unit === 'g' ? [1000, 'kg'] : unit === 'ml' ? [1000, 'l'] : [1, unit];
    return money(amount * multiplier / qty) + ' / ' + t('receiptUnit_' + label);
  };
  const row = (d: Draft) => {
    const g = group(d);
    const match = active.find(i => i.ingredient_id === g.mapping?.ingredient_id);
    return <label className={styles.row} key={g.id}>
      <input type="checkbox" checked={d.selected} onChange={e => patch(g.id, { selected: e.target.checked })} />
      <span><strong>{g.name}</strong>
        <small>{g.quantity} {t('receiptUnit_' + g.unit)} × {Number(g.unit_price).toLocaleString(locale, { maximumFractionDigits: 9 })} RSD</small>
        {match && <small>{t(g.mapping.suggested ? 'receiptSuggested' : 'receiptKnown')} · {match.alias || match.ingredient.name}</small>}
      </span>
      <strong>{money(g.total_minor)}</strong>
    </label>;
  };
  const other = drafts.filter(d => !known(group(d)));
  const valid = selected.length > 0 && selected.length <= 100 && (stage !== 'match' || selected.every(d => ready(group(d), d, active)));
  const review = summary || quote;
  const saving = busy && stage === 'review';

  return <Modal show centered scrollable fullscreen="sm-down" onHide={close}
    keyboard={!saving} backdrop={saving ? 'static' : true} aria-labelledby="receipt-title">
    <Modal.Header closeButton={!saving}>
      <Modal.Title id="receipt-title">{t('receiptImport')}</Modal.Title>
    </Modal.Header>
    <Modal.Body className={styles.body} ref={body}>
      {ticket && <div className={styles.ticket}>
        <div><strong>{ticket.merchant}</strong>
          <small>{new Date(ticket.fiscal_time).toLocaleString(locale, { timeZone: 'Europe/Belgrade', dateStyle: 'medium', timeStyle: 'short' })}</small>
        </div>
        <div><strong>{money(ticket.total_minor)}</strong><small>{summary ? t('receiptUse') : t('receiptBasket') + ' · ' + preview.groups.length}</small></div>
      </div>}
      {stage === 'read' && <>
        {pending && <Alert variant="warning">{t('receiptPending')}
          <Button variant="link" disabled={busy} onClick={() => read(pending, true)}>{t('receiptRetry')}</Button>
        </Alert>}
        <Reader busy={busy} submit={read} manual={() => { close(); onManual(); }} />
      </>}
      {stage === 'select' && <>
        <h3>{t('receiptUse')}</h3>
        <p>{t('receiptPick')}</p>
        {other.length !== drafts.length && <div className={styles.list}>{drafts.filter(d => known(group(d))).map(row)}</div>}
        {!!other.length && other.length !== drafts.length &&
          <Button variant="link" className="px-0" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {t(expanded ? 'receiptCollapse' : 'receiptOthers')} ({other.length})
          </Button>}
        {expanded && !!other.length && <div className={styles.list}>{other.map(row)}</div>}
      </>}
      {stage === 'match' && <>
        <h3>{t('receiptMatch')}</h3>
        <p>{t('receiptMatchHelp')}</p>
        <fieldset disabled={busy}>
          {selected.map(d => <Match key={d.group_id} group={group(d)} draft={d} ingredients={active}
            patch={change => patch(d.group_id, change)} money={money} />)}
        </fieldset>
        {!selected.length && <p>{t('receiptPick')}</p>}
      </>}
      {review && <>
        <h3>{t(summary ? duplicate ? 'receiptDuplicate' : 'receiptSuccess' : 'receiptReview')}</h3>
        {review.prices.map((price, index) => (
          <div className={styles.card} key={index}>
            <div>
              {!summary && <small>{selected.filter(d => d.ingredient_id
                ? d.ingredient_id === price.ingredient_id : d.new_ingredient?.name.trim() === price.name)
                .map(d => group(d).name).join(' + ')}</small>}
              <div className={styles.line}><strong>{price.name}</strong><strong>{money(price.total_minor)}</strong></div>
              <small>{price.quantity} {t('receiptUnit_' + price.unit)} · {rate(price.total_minor, Number(price.quantity), price.unit)}</small>
              {!summary && price.previous && <small>{t('receiptPrevious')} · {rate(price.previous.price * 100, price.previous.quantity, price.previous.unit)}</small>}
              {!summary && <small>{t(price.latest ? 'receiptUpdate' : 'receiptOlder')}</small>}
            </div>
          </div>
        ))}
        {quote && <>
          <p>{t('receiptHome')} · {money(quote.excluded_minor)}</p>
          <Alert variant="warning" className="mb-0">{t('receiptFinal')}</Alert>
        </>}
      </>}
    </Modal.Body>
    <Modal.Footer>
      {selected.length > 100 && <Alert className="w-100" variant="warning">{t('receiptMax')}</Alert>}
      {issue && <Alert className="w-100" variant="warning" role="alert">{t(issue)}</Alert>}
      {busy && <div role="status">{t('loading')}</div>}
      <div className={styles.footer}>
        {stage !== 'read' && stage !== 'done' && <strong>
          {stage === 'review' ? t('receiptUse') : t('receiptSelected') + ' ' + selected.length + ' / ' + drafts.length} · {stage === 'match' && '≈ '}{money(quote?.total_minor ?? subtotal)}
        </strong>}
        {stage === 'match' || stage === 'review'
          ? <Button variant="outline-secondary" disabled={busy || uncertain} onClick={back}>{t('receiptBack')}</Button>
          : <Button variant="outline-secondary" onClick={close}>{t(stage === 'done' ? 'close' : 'cancel')}</Button>}
        {stage !== 'read' && stage !== 'done' &&
          <Button disabled={busy || !valid} onClick={next}>
            {t(stage === 'review' ? uncertain ? 'receiptRetry' : 'save' : stage === 'match' ? 'receiptReview' : 'receiptNext')}
          </Button>}
      </div>
    </Modal.Footer>
  </Modal>;
}
