import React from 'react';
import useTranslation from 'next-translate/useTranslation';
import { Button, Form } from 'react-bootstrap';
import type { CookingPlanPreview, CookingStockUse } from '../types/cooking';
import { displayGrams } from '../utils/cooking';

type Props = {
  preview?: CookingPlanPreview;
  uses: CookingStockUse[];
  disabled: boolean;
  onChange: (uses: CookingStockUse[], immediate: boolean) => void;
};

export function validStockUses(uses: CookingStockUse[], preview?: CookingPlanPreview) {
  return uses.every(({lot_id, quantity}) => {
    const limit = preview?.stock_options?.find(option => option.lot_id === lot_id);
    return /^\d+(\.\d{1,3})?$/.test(quantity) && Number(quantity) > 0 &&
      (!preview?.stock_options || (!!limit && Number(quantity) <= Number(limit.max_quantity)));
  });
}

export function CookingStockPicker({preview, uses, disabled, onChange}: Props) {
  const { t } = useTranslation('common');
  const options = preview?.stock_options;
  const visible = new Set((options || []).map(option => option.lot_id));
  uses.forEach(use => visible.add(use.lot_id));
  if (!visible.size || (preview && !options)) return null;
  return <fieldset disabled={disabled} className="mt-3 mb-2">
    <legend className="h5">{t('cookingUseStock')}</legend>
    <p className="text-tertiary">{t('cookingHoldHint')}</p>
    {Array.from(visible).map(id => {
      const lot = preview?.stock?.lots?.find(row => row.id === id);
      const option = options?.find(row => row.lot_id === id);
      const max = Number(option?.max_quantity || 0);
      const value = uses.find(use => use.lot_id === id)?.quantity || '';
      const unit = lot?.unit === 'pcs' ? t('receiptUnit_pcs') : 'g';
      const label = [lot?.name, '#' + id].filter(Boolean).join(' · ');
      const change = (quantity: string, immediate = true) => {
        const rest = uses.filter(use => use.lot_id !== id);
        onChange(quantity && !(immediate && quantity === "0") ? [...rest, {lot_id: id, quantity}] : rest, immediate);
      };
      return <div key={id} className="d-flex flex-wrap align-items-center justify-content-between gap-2 border-top py-2">
        <div><strong>{label}</strong>
          {lot && option && <small className="d-block text-tertiary">{t('cookingUsableLimit')} {displayGrams(option.max_quantity)} {unit}</small>}
          {options && value && !option && <small className="d-block text-warning">{t('cookingIssueStock')}</small>}
          {option?.reason && <small className="d-block text-warning">{t(option.reason === 'incompatible_composition' ? 'cookingPackChanged' : 'cookingCovered')}</small>}
        </div>
        <div className="d-flex flex-wrap align-items-center gap-2">
          {lot && max > 0 ? lot.kind === 'packaged' ? <>
            <Button variant="outline-secondary" aria-label={'− ' + label} disabled={!value} onClick={() => change(String(Number(value) - 1))}>−</Button>
            <span>{Number(value)} {unit}</span>
            <Button variant="outline-secondary" aria-label={'+ ' + label} disabled={Number(value) >= max} onClick={() => change(String(Number(value) + 1))}>+</Button>
          </> : <>
            <Form.Control aria-label={label + ' (g)'} inputMode="decimal" placeholder="0" style={{width: '8rem'}}
              value={value} onChange={event => change(event.target.value.replace(',', '.'), false)}
              isInvalid={!!value && !validStockUses([{lot_id: id, quantity: value}], preview)} />
            <span>g</span>
          </> : value && <span>{displayGrams(value)} {lot && unit}</span>}
          {value && <Button variant="link" aria-label={t('cookingDropLot') + ' ' + label} onClick={() => change('')}>{t('cookingDropLot')}</Button>}
        </div>
      </div>;
    })}
  </fieldset>;
}
