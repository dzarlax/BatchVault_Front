import SelectDropdown from './SelectDropdown';
import React, { useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';
import useTranslation from 'next-translate/useTranslation';
import useSWR from 'swr';
import { useWorkspace } from '../utils/workspaceContext';
import fetcher from '../utils/fetcher';
import { workspaceFetcher, workspaceKey } from '../utils/workspaceSWR';
import type { PackagingInput, PackagingRow, PackagingSummary, PackagingHistory } from '../types/cooking';

type Material = { id:number; name:string; unit_cost:string|null };
type Catalog = { materials:Material[]; defaults:(Omit<PackagingRow,'filled'|'spoiled'> & {count:number})[]; currency:string };
function useMaterials() {
  const {selectedWorkspaceId} = useWorkspace();
  return useSWR<Catalog>(workspaceKey('/api/packaging',selectedWorkspaceId),workspaceFetcher,{shouldRetryOnError:false});
}

export function packingPayload(value?:PackagingSummary): PackagingInput|undefined {
  if (!value) return;
  return {rows:value.rows.map(({product_id,material_id,half,filled,spoiled})=>({product_id,material_id,half,filled,spoiled})),unrecorded:value.unrecorded,quote:value.quote};
}

const decimal=(text:string)=>text.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
type RowProps = {disabled:boolean; product:number; rows:PackagingRow[]; materials:Material[]; onChange:(rows:PackagingRow[])=>void; defaults?:boolean};
function Rows({disabled,product,rows,materials,onChange,defaults}:RowProps) {
  const {t}=useTranslation('common');
  return <>
    {rows.map((row,i)=>{
      const update=(change:Partial<PackagingRow>)=>onChange(rows.map((r,j)=>j===i?{...r,...change}:r));
      return <div className="d-flex flex-wrap align-items-end gap-2 my-2" key={i}>
        <SelectDropdown label={t('bagMaterial')} isDisabled={disabled}
          options={materials.map(m=>({value:m.id,label:m.name}))}
          value={{value:row.material_id,label:materials.find(m=>m.id===row.material_id)?.name ?? '#'+row.material_id}}
          onChange={({value}:{value:number})=>update({material_id:value})}/>
        <SelectDropdown label={t('bagSize')} isDisabled={disabled} isSearchable={false}
          options={[{value:0,label:t('bagWhole')},{value:1,label:t('bagHalf')}]}
          value={{value:+row.half,label:t(row.half?'bagHalf':'bagWhole')}}
          onChange={({value}:{value:number})=>update({half:value===1})}/>
        {(['filled','spoiled'] as const).map(k=>defaults&&k==='spoiled'?null:
          <label key={k}>{t(k==='spoiled'?'bagSpoiled':defaults?'bagPerUnit':'bagFilled')}
            <Form.Control style={{width:'6rem'}} type="number" min={defaults?1:0} step={1} value={Number.isNaN(row[k])?'':row[k]}
              onChange={e=>update({[k]:e.target.value===''?NaN:Number(e.target.value)})}/>
          </label>)}
        <Button variant="link" onClick={()=>onChange(rows.filter((_,j)=>j!==i))}>{t('bagRemove')}</Button>
      </div>;
    })}
    <Button size="sm" variant="outline-secondary" disabled={!materials.length} onClick={()=>onChange([...rows,{product_id:product,material_id:materials[0].id,half:false,filled:1,spoiled:0}])}>+ {t('bagMaterial')}</Button>
  </>;
}

function Summary({value}: {value:PackagingSummary}) {
  const {t}=useTranslation('common');
  return <div className="py-2">
    <strong>{t('bagFilled')} {value.filled} · {t('bagSpoiled')} {value.spoiled} · {value.total==null?t('bagUnknown'):value.total+' '+value.currency}</strong>
    {value.rows.map((r,i)=><div key={i}>{r.name} · {r.filled} {t('bagFilled')} + {r.spoiled} {t('bagSpoiled')} ({t(r.half?'bagHalf':'bagWhole')}) · {r.equivalents} × {r.unit_cost==null?'—':decimal(r.unit_cost)} = {r.cost==null?'—':decimal(r.cost)+' '+value.currency}</div>)}
    {(value.unrecorded.length>0||!value.rows.length)&&<div>{t('bagSkipped')} {value.unrecorded.map(id=>'#'+id).join(', ')}</div>}
  </div>;
}

export function PackagingEditor({summary,draft,products,disabled,onChange,current}:{
  summary:PackagingSummary;draft?:PackagingInput;products:{value:number;label:string}[];disabled:boolean;
  onChange:(data:PackagingInput)=>void;current:boolean
}) {
  const {t}=useTranslation('common');
  const {data}=useMaterials();
  const value=draft??packingPayload(summary)!;
  const ids=new Set([...value.rows.map(r=>r.product_id),...value.unrecorded]);
  if (!ids.size) return null;
  return <fieldset disabled={disabled} className="border rounded p-3 my-3">
    <h3 className="h5">{t('bagUsage')}</h3>
    {products.filter(p=>ids.has(p.value)).map(p=>{
      const rows=value.rows.filter(r=>r.product_id===p.value);
      return <div key={p.value} className="mb-2"><strong>{p.label}</strong>
        {!rows.length&&<span className="ms-2">{t('bagSkipped')}</span>}
        <Rows disabled={disabled} product={p.value} materials={data?.materials??[]} rows={rows} onChange={next=>onChange({
          rows:[...value.rows.filter(r=>r.product_id!==p.value),...next],
          unrecorded:[...value.unrecorded.filter(id=>id!==p.value),...(next.length?[]:[p.value])]
        })}/>
      </div>;
    })}
    {!data?.materials.length&&<a href="/products">{t('bagSettings')}</a>}
    {current?<Summary value={summary}/>:<p className="mt-2">{t('bagRefresh')}</p>}
  </fieldset>;
}

export function PackagingLog({history}:{history:PackagingHistory}) {
  const {t}=useTranslation('common');
  if (!history.sessions.length) return null;
  const totals = new Map<number,{name:string;quantity:number}>();
  for (const session of history.sessions) {
    for (const row of session.rows) {
      const previous=totals.get(row.material_id)?.quantity??0;
      totals.set(row.material_id,{name:row.name,quantity:previous+Number(row.equivalents)});
    }
  }
  return <section className="cooking-panel">
    <h3 className="h5">{t('bagUsage')} · {history.filled} {t('bagFilled')} · {history.spoiled} {t('bagSpoiled')}</h3>
    {Array.from(totals,([id,m])=><div key={id}>{m.name} · {m.quantity.toFixed(1)}</div>)}
    {history.complete?Object.entries(history.totals).map(([c,v])=><strong key={c}>{v} {c} </strong>):t('bagUnknown')}
    {history.sessions.map((s,i)=><div key={i} className="border-top mt-2">#{i+1}<Summary value={s}/></div>)}
  </section>;
}

export function PackagingSettings({products}:{products:{id:number;name:string}[]}) {
  const {t}=useTranslation('common');
  const {selectedWorkspaceId,selectedWorkspace}=useWorkspace();
  const {data,mutate}=useMaterials();
  const [show,setShow]=useState(false);
  const [error,setError]=useState(false);
  const [saving,setSaving]=useState(false);
  const [product,setProduct]=useState(0);
  const [edit,setEdit]=useState<PackagingRow[]>();
  const [material,setMaterial]=useState<Material>();
  if(!data||!selectedWorkspaceId||selectedWorkspace?.role==='viewer') return null;
  const rows=edit??data.defaults.filter(d=>d.product_id===product).map(d=>({...d,filled:d.count,spoiled:0}));
  const save=async(path:string,body:unknown,method='PUT')=>{
    setSaving(true);setError(false);
    try{
      await fetcher('/api/packaging/'+path,{method,body:JSON.stringify(body),headers:{'X-Workspace-ID':selectedWorkspaceId},ignoreForbiddenAuthError:true});
      await mutate();
      setEdit(undefined);setMaterial(undefined);
    }catch{setError(true)}finally{setSaving(false)}
  };
  return <>
    <Button variant="outline-secondary" onClick={()=>setShow(true)}>{t('bagSettings')}</Button>
    <Modal show={show} size="lg" onHide={()=>{if(!saving){setShow(false);setEdit(undefined);setMaterial(undefined);setError(false)}}}>
      <Modal.Header closeButton><Modal.Title>{t('bagSettings')}</Modal.Title></Modal.Header>
      <Modal.Body><fieldset disabled={saving}>
        {error&&<div role="alert" className="alert alert-danger">{t('bagError')}</div>}
        <fieldset disabled={!!edit}>
          {data.materials.map(m=><Button key={m.id} variant="outline-secondary" className="me-2 mb-2" onClick={()=>setMaterial(m)}>{m.name} · {m.unit_cost==null?'—':decimal(m.unit_cost)} {data.currency}</Button>)}
          <Button variant="link" onClick={()=>setMaterial({id:0,name:'',unit_cost:null})}>+ {t('bagMaterial')}</Button>
          {material&&<div className="d-flex gap-2 flex-wrap align-items-end">
            <label>{t('bagMaterial')}<Form.Control value={material.name} onChange={e=>setMaterial({...material,name:e.target.value})}/></label>
            <label>{t('bagPrice')} · {data.currency}<Form.Control inputMode="decimal" value={material.unit_cost??''} onChange={e=>setMaterial({...material,unit_cost:e.target.value.replace(',','.')||null})}/></label>
            <Button disabled={!material.name.trim()} onClick={()=>save(material.id?'materials/'+material.id:'materials',{...material,currency:data.currency,archived:false},material.id?'PUT':'POST')}>{t('save')}</Button>
            {!!material.id&&<Button variant="outline-danger" onClick={()=>{if(window.confirm(t('bagArchiveConfirm'))) void save('materials/'+material.id,{...material,currency:data.currency,archived:true})}}>{t('bagArchive')}</Button>}
            <Button variant="link" onClick={()=>setMaterial(undefined)}>{t('cancel')}</Button>
          </div>}
        </fieldset>
        <hr/>
        <fieldset disabled={!!material}>
          <SelectDropdown label={t('bagDefault')} isDisabled={saving || !!material || !!edit}
            options={[{value:0,label:'—'},...products.map(p=>({value:p.id,label:p.name}))]}
            value={{value:product,label:products.find(p=>p.id===product)?.name ?? '—'}}
            onChange={({value}:{value:number})=>setProduct(value)}/>
          {!!product&&<div className="mt-2">
            <Rows disabled={saving || !!material} product={product} rows={rows} materials={data.materials} defaults onChange={setEdit}/>
            {edit&&<><Button className="ms-2" disabled={edit.some(r=>!Number.isSafeInteger(r.filled)||r.filled<=0)} onClick={()=>save('defaults/'+product,{rows:edit.map(({material_id,half,filled})=>({material_id,half,count:filled}))})}>{t('save')}</Button>
            <Button variant="link" onClick={()=>setEdit(undefined)}>{t('cancel')}</Button></>}
          </div>}
        </fieldset>
      </fieldset></Modal.Body>
    </Modal>
  </>;
}
