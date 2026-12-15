import SelectDropdown from './SelectDropdown';
import React, { useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import useTranslation from 'next-translate/useTranslation';
import useSWR from 'swr';
import { useWorkspace } from '../utils/workspaceContext';
import { workspaceFetcher, workspaceKey } from '../utils/workspaceSWR';
import fetcher from '../utils/fetcher';

type Rates = Partial<Record<'hourly_rate'|'energy'|'kwh'|'tariff',string>>;
type Device = {name:string;count:number;watts:string;hours:string};
type Settings = Rates & {currency:string; devices?:Device[]};
type Mode = 'flat'|'meter'|'devices';
const emptyDevice=():Device=>({name:'',count:1,watts:'',hours:''});
type Amount = string|null;
type Ingredient = {key:string; recipe_id:number; name:string; unit:string; quantity:string; amount:Amount; date?:string};
type Preview = {
  currency:string; quote:string; coverage:string; ingredients:Ingredient[]; issues:string[];
  flavors:{recipe_id:number;cost:Amount;per_100g:Amount}[];
  products:{product_id:number;packaging:Amount;packing_labor:Amount}[];
  energy:Amount; production_labor:Amount; packing_labor:Amount;
};
type Edits = {quantity?:string;amount?:string};
export type ReviewedCost = {signature:string;cost?:Rates & {quote:string}};
const settingsPath='/api/cooking/cost-settings';
const options = {shouldRetryOnError:false,dedupingInterval:0};
const request=(path:string,method:string,workspace:string,body:unknown)=>fetcher(path,{
  method,body:JSON.stringify(body),headers:{'X-Workspace-ID':workspace},ignoreForbiddenAuthError:true,
});
const format=(lang:string,currency:string)=>(value:Amount)=>value==null?'—':new Intl.NumberFormat(lang==='rs'?'sr-Latn':lang,{style:'currency',currency,maximumFractionDigits:4}).format(Number(value));

function DecimalField({label,value,change,hint}:{label:string;value?:string;change:(v?:string)=>void;hint?:string}) {
  return <label style={{flex:'1 1 8rem',minWidth:0}}>{label}
    <Form.Control inputMode="decimal" placeholder={hint} value={value??''} onChange={e=>change(e.target.value.trim().replace(',','.')||undefined)}/>
  </label>;
}

function RateFields({rates,defaults={},production,update}:{rates:Rates;defaults?:Rates;production:boolean;update:(v:Rates)=>void}) {
  const {t}=useTranslation('common');
  const placeholder=(name:keyof Rates)=>{
    if(name==='energy'&&(rates.kwh||rates.tariff))return;
    if((name==='kwh'||name==='tariff')&&rates.energy)return;
    return defaults[name];
  };
  const field=(name:keyof Rates)=> <DecimalField key={name} label={t('pc_'+name)} value={rates[name]} hint={placeholder(name)}
    change={v=>update({...rates,...(v&&name==='energy'?{kwh:undefined,tariff:undefined}:v&&name!=='hourly_rate'?{energy:undefined}:{}),[name]:v})}/>;
  return <div className="d-flex flex-wrap align-items-end gap-2 mb-2">
    {field('hourly_rate')}{production&&<>{field('energy')}<small>{t('pc_or')}</small>{field('kwh')}{field('tariff')}</>}
  </div>;
}

export function RateSettings() {
  const {t}=useTranslation('common');
  const {selectedWorkspaceId:ws,selectedWorkspace}=useWorkspace();
  const {data,error,mutate}=useSWR<Settings>(workspaceKey(settingsPath,ws),workspaceFetcher,options);
  const [draft,setDraft]=useState<Settings>();
  const [selection,setSelection]=useState<Mode>();
  const values=draft??data;
  const devices=values?.devices??[];
  const mode=selection??(devices.length?'devices':values?.kwh!=null||values?.tariff!=null?'meter':'flat');
  const canSave=!!draft&&(mode!=='devices'||(!!draft.tariff&&devices.length>0&&devices.every(d=>
    d.name.trim()&&Number.isSafeInteger(d.count)&&d.count>0&&d.watts&&d.hours)));
  function update(patch:Partial<Settings>){
    if (!values) return;
    setNotice('');
    setDraft({...values,...patch});
  }
  function changeDevice(index:number,patch:Partial<Device>){
    update({devices:devices.map((d,i)=>i===index?{...d,...patch}:d)});
  }
  const rate=(field:keyof Rates)=><DecimalField label={t('pc_'+field)} value={values?.[field]}
    change={value=>update({[field]:value})}/>;
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  async function save(){
    if (!ws||!data||!draft||!canSave) return;
    setBusy(true);
    try {
      const energy=mode==='devices'?{devices,tariff:draft.tariff}:mode==='flat'?{energy:draft.energy}:{kwh:draft.kwh,tariff:draft.tariff};
      const result=await request(settingsPath,'PUT',ws,{currency:data.currency,hourly_rate:draft.hourly_rate,...energy});
      await mutate(result,false); setDraft(undefined); setNotice('pc_saved');
    } catch { setNotice('pc_error'); }
    finally {setBusy(false);}
  }
  return <details className="cooking-panel mb-3">
    <summary className="fw-semibold">{t('pc_rates')} {data?.currency}</summary>
    {error&&<p role="alert">{t('pc_error')}</p>}
    {data&&<fieldset disabled={busy||selectedWorkspace?.role==='viewer'}>
      <p className="small mt-2">{t('pc_ratesHint')}</p>
      <div className="d-flex gap-2 flex-wrap align-items-end mb-3">
        {rate('hourly_rate')}
        <SelectDropdown label={t('pc_method')} isDisabled={busy || selectedWorkspace?.role==='viewer'}
          isSearchable={false} value={{value:mode,label:t('pc_'+mode)}}
          options={(['flat','meter','devices'] as const).map(m=>({value:m,label:t('pc_'+m)}))}
          onChange={({value:choice}:{value:Mode})=>{
            setSelection(choice);
            update(choice==='devices'?{devices:devices.length?devices:[emptyDevice()],kwh:undefined}:mode==='devices'?{kwh:undefined}:{});
          }}/>
        {mode==='flat'?rate('energy'):<>{mode==='meter'&&rate('kwh')}{rate('tariff')}</>}
      </div>
      {mode==='devices'&&<>
        <p>{t('pc_estimateHint')} {!draft&&data.kwh!=null&&<strong>{data.kwh} {t('pc_kwh')}</strong>}</p>
        {devices.map((device,i)=><div key={i} className="d-flex flex-wrap align-items-end gap-2 mb-2">
          <label style={{flex:'2 1 12rem',minWidth:0}}>{t('pc_device')}
            <Form.Control value={device.name} onChange={e=>changeDevice(i,{name:e.target.value})}/>
          </label>
          <label style={{flex:'1 1 6rem',minWidth:0}}>{t('pc_count')}
            <Form.Control type="number" min="1" step="1" value={device.count||''}
              onChange={e=>changeDevice(i,{count:Number(e.target.value)})}/>
          </label>
          {(['watts','hours'] as const).map(field=><DecimalField key={field} label={t('pc_'+field)}
            value={device[field]} change={value=>changeDevice(i,{[field]:value??''})}/>)}
          <Button variant="outline-danger" onClick={()=>update({devices:devices.filter((_,index)=>index!==i)})}>{t('pc_remove')}</Button>
        </div>)}
        <Button className="mb-3" variant="outline-primary" onClick={()=>update({devices:[...devices,emptyDevice()]})}>{t('pc_add')}</Button>
        <br/>
      </>}
      <Button disabled={!canSave} onClick={save}>{t('pc_save')}</Button>
      <span role="status" className="ms-2">{notice&&t(notice)}</span>
    </fieldset>}
  </details>;
}

function Issues({codes}:{codes:string[]}) {
  const {t}=useTranslation('common');
  const known=['missing_price','missing_energy','missing_time','missing_packaging','missing_source','uncovered_units','unmatched_issue','currency_mismatch'];
  return codes?.length?<ul className="small">{Array.from(new Set(codes)).map(code=>
    <li key={code}>{t('pc_'+(known.includes(code)?code:'incomplete'))}</li>)}</ul>:null;
}

type EditorProps={
  run:number; production:boolean; signature:string; payload:object; disabled:boolean;
  flavors:{recipe_id:number;name:string}[]; products:{value:number;label:string}[];
  lines:{product_id:number}[]; reviewed:(value?:ReviewedCost)=>void;
};
export function CostEditor({run,production,signature,payload,disabled,flavors,products,lines,reviewed}:EditorProps) {
  const {t,lang}=useTranslation('common');
  const {selectedWorkspaceId:ws}=useWorkspace();
  const {data:defaults}=useSWR<Settings>(workspaceKey(settingsPath,ws),workspaceFetcher,options);
  const [rates,setRates]=useState<Rates>({});
  const [minutes,setMinutes]=useState<string>();
  const [packing,setPacking]=useState<string>();
  const [split,setSplit]=useState<Record<number,string|undefined>>({});
  const [edits,setEdits]=useState<Record<string,Edits>>({});
  const [confirmed,setConfirmed]=useState(false);
  const [preview,setPreview]=useState<Preview>();
  const [busy,setBusy]=useState(false);
  const [current,setCurrent]=useState(false);
  const [failed,setFailed]=useState(false);
  const active=React.useRef(true);
  React.useEffect(()=>{active.current=true;return ()=>{active.current=false}},[]);
  const [skip,setSkip]=useState(false);
  const flavor=(id:number)=>flavors.find(f=>f.recipe_id===id)?.name||'#'+id;
  const product=(id:number)=>products.find(p=>p.value===id)?.label||'#'+id;
  const invalidate=()=>{reviewed();setCurrent(false);setFailed(false);setConfirmed(false)};
  async function calculate(){
    if(!ws)return;
    const cost={...rates,production_minutes:minutes,packing_minutes:packing,confirmed,
      product_minutes:Object.values(split).some(Boolean)?split:undefined,
      overrides:Object.entries(edits).filter(([,e])=>e.quantity||e.amount).map(([key,e])=>({key,...e}))};
    setBusy(true);setFailed(false);reviewed();setCurrent(false);
    try {
      const result:Preview=await request('/api/cooking-runs/'+run+'/cost-preview','POST',ws,{...payload,cost});
      if (!active.current) return;
      setPreview(result);setCurrent(true);
      reviewed({signature,cost:{...cost,quote:result.quote}});
    } catch {setFailed(true)}
    finally {setBusy(false)}
  }
  const money=format(lang,preview?.currency||defaults?.currency||'RSD');
  return <fieldset className="border rounded p-3 my-3" disabled={disabled||busy}>
    <legend className="h5">{t('pc_cost')} · {defaults?.currency}</legend>
    <Form.Check id="skip-production-cost" label={t('pc_skip')} checked={skip} onChange={e=>{
      setSkip(e.target.checked);invalidate();if(e.target.checked)reviewed({signature});
    }}/>
    {skip && <p role="alert">{t('oaIncomplete')}</p>}
    {!skip&&<>
      <p className="small my-2">{t('pc_defaults')}</p>
      <p className="small">{production && <>{t('pc_energy')} · {t(rates.energy||rates.kwh?'oaEntered':'oaSaved')} / </>}
        {t('pc_hourly_rate')} · {t(rates.hourly_rate?'oaEntered':'oaSaved')}</p>
      <RateFields production={production} rates={rates} defaults={defaults} update={v=>{invalidate();setRates(v)}}/>
      <div className="d-flex flex-wrap gap-2 mb-2">
        {production&&<DecimalField label={t('pc_minutes')} value={minutes} change={v=>{invalidate();setMinutes(v)}}/>}
        {!!lines.length&&<DecimalField label={t('pc_packingMin')} value={packing} change={v=>{invalidate();setPacking(v)}}/>}
      </div>
      {lines.length>1&&<details className="mb-2"><summary>{t('pc_split')}</summary>
        <div className="d-flex flex-wrap gap-2">{lines.map(({product_id:id})=>
          <DecimalField key={id} label={product(id)} value={split[id]} change={v=>{invalidate();setSplit({...split,[id]:v})}}/>)}</div>
      </details>}
      {!!preview?.ingredients?.length&&<details open><summary>{t('pc_ingredients')}</summary>
        {preview.ingredients.map(row=><div className="d-flex gap-2 flex-wrap align-items-end mb-2" key={row.key}>
          <div style={{flex:'2 1 12rem'}}>{flavor(row.recipe_id)} · {row.name} <small>{row.date?.slice(0,10)}</small></div>
          {(['quantity','amount'] as const).map(field=><DecimalField key={field} label={field==='quantity'?row.unit:t('pc_line')}
            hint={field==='quantity'?row.quantity:row.amount??'—'} value={edits[row.key]?.[field]}
            change={v=>{invalidate();setEdits({...edits,[row.key]:{...edits[row.key],[field]:v}})}}/>)}
        </div>)}
      </details>}
      {preview&&<Form.Check id="confirm-production-cost" className="my-2" checked={confirmed} label={t('pc_confirm')} onChange={e=>{invalidate();setConfirmed(e.target.checked)}}/>}
      <Button variant="outline-primary" onClick={calculate}>{t('pc_preview')}</Button>
      {failed&&<p role="alert">{t('pc_error')}</p>}
      {current&&preview&&<div role="status" className="mt-2">
        <b>{t('pc_'+preview.coverage)}</b>
        <Issues codes={preview.issues}/>
        {production&&<div>{t('pc_energy')} {money(preview.energy)} · {t('pc_production_labor')} {money(preview.production_labor)}</div>}
        {preview.flavors?.map(f=><div key={f.recipe_id}>{flavor(f.recipe_id)} · {money(f.cost)} ({money(f.per_100g)} / 100 g)</div>)}
        {preview.products?.map(p=><div key={p.product_id}>{product(p.product_id)} · {t('pc_packaging')} {money(p.packaging)} · {t('pc_packing_labor')} {money(p.packing_labor)}</div>)}
      </div>}
    </>}
  </fieldset>;
}

type Bucket={order_ids?:number[];count:number; revenue:string; cost:Amount; before_labor:Amount; profit:Amount};
type Report={currency:string; measured:Bucket; rate_based:Bucket; incomplete:Bucket; combined:Bucket; losses:string; unknown_losses:number; unmatched_issues:number};
type OrderProfit={currency:string; coverage:string; earned:boolean; issues:string[]; uncovered_units:number}
  &Record<'ingredients'|'energy'|'production_labor'|'packaging'|'packing_labor'|'profit'|'before_labor'|'known_cost'|'cost'|'discount'|'variance'|'estimated_profit'|'estimate'|'revenue'|'margin_percent',Amount>;
export function ProfitPanel({order}:{order?:number}) {
  const {t,lang}=useTranslation('common');
  const {selectedWorkspaceId:ws,selectedWorkspace}=useWorkspace();
  const [selected,setSelected]=useState<{workspace:string;id:number}>();
  const enabled=selectedWorkspace?.capabilities?.production_profit_v1===true;
  const {data:report,error:reportError}=useSWR<Report>(workspaceKey('/api/dashboard/production-profit',ws,enabled&&!order),workspaceFetcher,options);
  const {data:item,error:orderError}=useSWR<OrderProfit>(workspaceKey('/api/orders/'+order+'/profit',ws,enabled&&!!order),workspaceFetcher,options);
  if(!enabled)return null;
  const money=format(lang,item?.currency||report?.currency||'RSD');
  return <section className="border rounded p-3 my-3">
    <h3 className="h5">{t(order?'pc_order':'pc_report')}</h3>
    {reportError||orderError?<p role="alert">{t('pc_error')}</p>:null}
    {item&&<><div>{t(item.earned?'pc_earned':'pc_pending')} · {t('pc_'+item.coverage)}</div>
      <p className="h5 mt-2">{t('pc_profit')} · {item.profit==null ? t('pc_incomplete') : money(item.profit)}</p>
      <Issues codes={item.issues}/>
      {!!item.uncovered_units&&<p>{t('pc_uncovered_units')} · {item.uncovered_units}</p>}
      <dl className="row mb-0">{(['revenue','discount','estimate','estimated_profit','ingredients','energy','production_labor','packaging','packing_labor','known_cost','cost','before_labor','variance','margin_percent'] as const).filter(k=>k!=='known_cost'||item.cost==null).map(k=>
        <React.Fragment key={k}><dt className="col-7">{t(k==='energy'?'pc_orderEnergy':'pc_'+k)}</dt><dd className="col-5 text-end text-break">
          {k==='margin_percent'&&item[k]!=null?Number(item[k]).toLocaleString(lang==='rs'?'sr-Latn':lang)+'%':money(item[k])}
        </dd></React.Fragment>)}</dl></>}
    {report&&<>
      <p className="h5">{t('pc_combined')} · {report.combined.count} · {t('pc_profit')} {money(report.combined.profit)}</p>
      <div className="row g-3">{(['measured','rate_based','incomplete'] as const).map(k=>
        <div className="col-12 col-md-4" key={k}>
          <strong>{t('pc_'+k)} · {report[k].count}</strong>
          {!!report[k].order_ids?.length && <details><summary>{t('orders')}</summary>
            {report[k].order_ids.map(id=><Button key={id} size="sm" className="me-1 mb-1" variant="outline-secondary" onClick={()=>setSelected({workspace:String(ws),id})}>#{id}</Button>)}
          </details>}
          {(['revenue','cost','before_labor','profit'] as const).map(field=>
            <div className="d-flex flex-wrap justify-content-between gap-1" key={field}><span>{t('pc_'+field)}</span><span>{money(report[k][field])}</span></div>)}
        </div>)}</div>
      {selected?.workspace===String(ws) && <div>
        <Button size="sm" variant="outline-secondary" onClick={()=>setSelected(undefined)}>{t('close')} #{selected.id}</Button>
        <ProfitPanel key={selected.id} order={selected.id}/>
      </div>}
      <p className="mt-3 mb-0">{t('pc_loss')} {money(report.losses)} · {t('pc_unknown')} {report.unknown_losses} · {t('pc_unmatched_issue')} {report.unmatched_issues}</p>
    </>}
  </section>;
}
