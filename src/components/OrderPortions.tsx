import SelectDropdown from './SelectDropdown';
import React, { useState } from 'react';
import useSWR from 'swr';
import { Button, Form } from 'react-bootstrap';
import useTranslation from 'next-translate/useTranslation';
import type { LineConfiguration, OrderItem, Recipe } from '../types/api';
import { workspaceKey, workspaceFetcher } from '../utils/workspaceSWR';
import { useWorkspace } from '../utils/workspaceContext';
import fetcher from '../utils/fetcher';

interface Quote {
  configuration: LineConfiguration;
  quote_token: string;
  reference_price: number;
  cost_price: number;
}

export function portionText(config?: LineConfiguration, names?: {id:number;name:string}[]) {
  if (!config) return '';
  return [...config.portions.map(p => (p.recipe_name || names?.find(r => r.id === p.recipe_id)?.name || '#' + p.recipe_id)
    + ' · ' + p.count + ' × ' + p.grams + ' g'), config.note].filter(Boolean).join(', ');
}

export function OrderPortions({ item, apply, editing, toggle, assortment }: {
  item: OrderItem; assortment: boolean; apply: (patch: Partial<OrderItem>) => void; editing: boolean; toggle: (open:boolean)=>void;
}) {
  const { t } = useTranslation('common');
  const { selectedWorkspaceId: ws, selectedCurrency } = useWorkspace();
  const { data: recipes } = useSWR<Recipe[]>(workspaceKey('/api/recipes',ws,editing || !!item.configuration),workspaceFetcher);
  const [draft,setDraft] = useState<LineConfiguration>();
  const [quote,setQuote] = useState<Quote>();
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const [reset,setReset] = useState(false);

  const change = (value:LineConfiguration) => {
    setDraft(value); setQuote(undefined); setReset(false); setFailed(false);
  };
  async function preview(configuration?:LineConfiguration, restore=false) {
    if (!ws) return;
    setBusy(true); setFailed(false); setQuote(undefined);
    try {
      const result:Quote = await fetcher('/api/orders/line-preview',{
        method:'POST',ignoreForbiddenAuthError:true,headers:{'Content-Type':'application/json','X-Workspace-ID':ws},
        body:JSON.stringify({product_id:item.product_id,configuration})
      });
      if (!result.configuration?.portions?.length || !result.quote_token || !Number.isFinite(result.cost_price)) throw new Error();
      setDraft(result.configuration); setReset(restore);
      if (configuration || restore) setQuote(result);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  if (!editing) return <>
    {item.configuration && <p className="text-break">{portionText(item.configuration,recipes)}</p>}
    <Button size="sm" variant="outline-secondary" onClick={() => {
      toggle(true); setDraft(item.configuration); setQuote(undefined); setFailed(false);
      if (!item.configuration) void preview();
    }}>{t('oaPortions')}</Button>
  </>;
  return <fieldset disabled={busy} className="border rounded p-2">
    <legend className="h6">{t('oaPortions')}</legend>
    {draft?.portions.map((row,i) => {
      const patch = (fields:Partial<typeof row>) => change({...draft,portions:draft.portions.map((p,j)=>i===j?{...p,...fields}:p)});
      return <div key={i} className="mb-2">
        <SelectDropdown isDisabled={busy || !assortment} aria-label={t('recipe')}
          options={recipes?.map(r=>({value:r.id,label:r.name})) ?? []}
          value={{value:row.recipe_id,label:recipes?.find(r=>r.id===row.recipe_id)?.name ?? '#'+row.recipe_id}}
          onChange={({value}:{value:number})=>patch({recipe_name:undefined,recipe_id:value})}/>
        <div className="d-flex align-items-center gap-1 mt-1">
          <Form.Control disabled={assortment} aria-label={t('quantity')} type="number" min="1" value={row.count||''} onChange={e=>patch({count:Number(e.target.value)})}/> ×
          <Form.Control disabled={assortment} aria-label={t('cookingFinishedGrams')} inputMode="decimal" value={row.grams} onChange={e=>patch({grams:e.target.value.replace(',','.')})}/> g
          <Button variant="outline-secondary" disabled={assortment || draft.portions.length===1} aria-label={t('delete')} onClick={()=>change({...draft,portions:draft.portions.filter((_,j)=>i!==j)})}>−</Button>
        </div>
      </div>;
    })}
    {draft && <>
      <Button size="sm" variant="outline-secondary" disabled={assortment} onClick={()=>change({...draft,portions:[...draft.portions,{...draft.portions[0],count:1}]})}>+ {t('recipe')}</Button>
      <Form.Control className="my-2" aria-label={t('oaNote')} placeholder={t('oaNote')} value={draft.note||''} onChange={e=>change({...draft,note:e.target.value})}/>
    </>}
    {failed && <p role="alert">{t('oaInvalid')}</p>}
    {quote && <p role="status">{t('costPrice')} · {item.cost_price} → {quote.cost_price} {selectedCurrency}</p>}
    <div className="d-flex flex-wrap gap-2">
      <Button size="sm" variant="outline-secondary" onClick={()=>toggle(false)}>{t('cancel')}</Button>
      <Button size="sm" variant="outline-secondary" onClick={()=>preview(undefined,true)}>{t('oaDefault')}</Button>
      {quote ? <Button size="sm" onClick={()=>{
        apply({configuration:reset?undefined:quote.configuration,reset_configuration:reset && !!item.id || undefined,
          cost_price:quote.cost_price,quote_token:reset && !item.id?undefined:quote.quote_token});
        toggle(false);
      }}>{t('saveChanges')}</Button> :
      <Button size="sm" disabled={!draft} onClick={()=>preview(draft)}>{t('pc_preview')}</Button>}
    </div>
  </fieldset>;
}
