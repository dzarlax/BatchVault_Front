import { Form, Button } from 'react-bootstrap';
import useTranslation from 'next-translate/useTranslation';
import { WorkspaceIngredient } from '../../types/api';
import { getWorkspaceIngredientLabel, resolveWorkspaceIngredientUnits } from '../../utils/ingredientUnitContract';
import { getIngredientTypeOptions } from '../../utils/ingredientTypes';
import { Draft, Group, PackUnit, positive, validAllocation } from '../../utils/receiptImports';
import SelectDropdown from '../SelectDropdown';
import styles from './receipt.module.css';

type Props = {
  group: Group;
  draft: Draft;
  ingredients: WorkspaceIngredient[];
  patch: (update: Partial<Draft>) => void;
  money: (minor: number) => string;
};

const availableUnits = (ingredient?: WorkspaceIngredient, type?: string) => {
  if (ingredient) return resolveWorkspaceIngredientUnits(ingredient).units;
  if (!type) return [];
  if (type === 'sauce') return ['ml', 'l'];
  if (type === 'package') return ['pcs'];
  return ['g', 'kg'];
};

export function ready(g: Group, d: Draft, list: WorkspaceIngredient[]) {
  const ingredient = list.find(i => i.ingredient_id === d.ingredient_id);
  if (!ingredient && !(d.new_ingredient?.name.trim() && d.new_ingredient.type && d.consent)) return false;
  return availableUnits(ingredient, d.new_ingredient?.type).includes(d.pack_unit) && validAllocation(g, d);
}

export default function Match({ group: g, draft: d, ingredients, patch, money }: Props) {
  const { t } = useTranslation('common');
  const types = getIngredientTypeOptions(t).filter(item => ['base', 'spice', 'sauce'].includes(item.value))
    .map(({ value, label }) => ({ value, label })).concat({ value: 'package', label: t('packing') });
  const options = ingredients.map(i => ({
    label: getWorkspaceIngredientLabel(i) + (i.alias && i.alias !== i.ingredient.name ? ' · ' + i.ingredient.name : ''),
    value: i.ingredient_id,
  }));
  const ingredient = ingredients.find(i => i.ingredient_id === d.ingredient_id);
  const units = availableUnits(ingredient, d.new_ingredient?.type);
  const packed = g.unit === 'pcs' || g.unit === 'unknown';
  const resetPack = (target?: WorkspaceIngredient, type?: string): Partial<Draft> => {
    const [unit] = availableUnits(target, type);
    return packed ? { pack_size: unit === 'pcs' && g.unit !== 'unknown' ? '1' : '', pack_unit: (unit || 'g') as PackUnit } : {};
  };
  const qty = Number(positive(d.selected_quantity));
  const countOK = qty > 0 && qty <= Number(g.quantity) && (g.unit !== 'pcs' || Number.isInteger(qty));
  const allocated = Math.round(g.total_minor * qty / Number(g.quantity));
  const packSize = Number(positive(d.pack_size));
  const scale = ['g', 'ml'].includes(d.pack_unit) ? 1000 : 1;
  const unit = scale === 1 ? d.pack_unit : d.pack_unit === 'g' ? 'kg' : 'l';
  const isSaved = Boolean(g.mapping && g.mapping.ingredient_id === d.ingredient_id);

  return (
    <section className={styles.card}>
      <div className={styles.line}>
        <div><strong>{g.name}</strong><small>{g.quantity} {t('receiptUnit_' + g.unit)} · {money(g.total_minor)}</small></div>
        <Button size="sm" variant="link" onClick={() => patch({ selected: false })}>{t('receiptSkip')}</Button>
      </div>
      <SelectDropdown isSearchable isClearable options={options} label={t('ingredient')}
        noOptionsMessage={t('receiptNothing')} placeholder={t('chooseIngredient')}
        value={options.find(option => option.value === d.ingredient_id) || null}
        onChange={option => patch({
          ingredient_id: option?.value, new_ingredient: undefined, consent: false,
          ...resetPack(ingredients.find(i => i.ingredient_id === option?.value)),
        })} />
      {isSaved && <small>{t(g.mapping.suggested ? 'receiptSuggested' : 'receiptKnown')}</small>}
      {!ingredient && !d.new_ingredient &&
        <Button variant="link" className="p-0" onClick={() => patch({
          new_ingredient: { name: '', type: '' }, ingredient_id: undefined, consent: false, ...resetPack(),
        })}>+ {t('addIngredient')}</Button>}
      {d.new_ingredient && <>
        <label>{t('ingredientName')}
          <Form.Control value={d.new_ingredient.name} maxLength={120}
            onChange={e => patch({ new_ingredient: { ...d.new_ingredient!, name: e.target.value }, consent: false })} />
        </label>
        <SelectDropdown label={t('ingredientType')} placeholder={t('chooseType')} options={types}
          value={types.find(item => item.value === d.new_ingredient.type) || null}
          onChange={option => patch({ new_ingredient: { ...d.new_ingredient!, type: option.value },
            consent: false, ...resetPack(undefined, option.value) })} />
        <label className={styles.toggle}><input type="checkbox" checked={d.consent}
          onChange={e => patch({ consent: e.target.checked })} />{t('receiptConsent')}</label>
      </>}
      {units.length > 0 && !units.includes(d.pack_unit) && <div className="text-danger">{t('receiptIncompatible')}</div>}
      <label>{t('receiptUse')} · {t('receiptUnit_' + g.unit)}
        <Form.Control inputMode="decimal" value={d.selected_quantity} isInvalid={!countOK}
          onChange={e => patch({ selected_quantity: e.target.value })} />
      </label>
      {!countOK && <small role="alert">{t('receiptCount')}</small>}
      {packed && units.length > 0 && <div className={styles.grid}>
        <label>{t('receiptPack')}
          <Form.Control inputMode="decimal" value={d.pack_size} isInvalid={!packSize || (d.pack_unit === 'pcs' && !Number.isInteger(packSize))}
            onChange={e => patch({ pack_size: e.target.value })} />
        </label>
        <SelectDropdown label={t('unit')} isSearchable={false} placeholder={t('unit')}
          options={units.map(value => ({ value, label: t('receiptUnit_' + value) }))}
          value={{ value: d.pack_unit, label: t('receiptUnit_' + d.pack_unit) }}
          onChange={option => patch({ pack_unit: option.value })} />
      </div>}
      {validAllocation(g, d) && <small>
        <strong>{t('receiptUse')} ≈ {money(allocated)}</strong>
        <span className="d-block">{money(allocated * scale / (qty * packSize))} / {t('receiptUnit_' + unit)}</span>
        {qty < Number(g.quantity) && <span>{t('receiptHome')} {Number((Number(g.quantity) - qty).toFixed(9))} {t('receiptUnit_' + g.unit)}</span>}
      </small>}
      <div>
        <label className={styles.toggle}><input type="checkbox" checked={d.mapping_action === 'save'}
          onChange={e => patch({ mapping_action: e.target.checked ? 'save' : 'keep' })} />{t('receiptRemember')}</label>
        {g.mapping && <label className={styles.toggle}><input type="checkbox" checked={d.mapping_action === 'forget'}
          onChange={e => patch({ mapping_action: e.target.checked ? 'forget' : 'keep' })} />{t('receiptForget')}</label>}
      </div>
    </section>
  );
}
