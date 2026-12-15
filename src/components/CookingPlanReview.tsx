import { portionText } from './OrderPortions';
import React, { useState } from 'react';
import Link from 'next/link';
import useTranslation from 'next-translate/useTranslation';
import { Alert, Button } from 'react-bootstrap';
import PackageModal from './modal/Products/PackageModal';
import type { CookingIssue, CookingPlan, CookingPlanInput, CookingFlavorPlan } from '../types/cooking';
import { displayGrams, flavorDemand } from '../utils/cooking';
import { useWorkspace } from '../utils/workspaceContext';

export function planIssues(cause: unknown): CookingIssue[] {
  const issues = (cause as { issues?: CookingIssue[] })?.issues;
  return Array.isArray(issues) ? issues.filter(item => typeof item?.code === 'string') : [];
}

const labels: Record<string, string> = {
  planned_yield_missing: 'cookingNoYield', base_selection_required: 'cookingIssueBaseSelection',
  base_missing: 'cookingBaseNotAvailable', package_weight_missing: 'cookingNeedWeight',
  recipe_missing: 'cookingNeedRecipe', unknown_recipe: 'cookingIssueRecipeUnavailable',
  unknown_product: 'cookingIssueProductUnavailable', empty_order: 'cookingEmptyOrder',
  order_changed: 'cookingBadOrder', order_unavailable: 'cookingBadOrder', not_found: 'cookingBadOrder', invalid_quantity: 'cookingBadOrder'
};

export function PlanIssues({ issues, blocked = false }: { issues: CookingIssue[]; blocked?: boolean }) {
  const { t } = useTranslation('common');
  const { selectedWorkspaceId: workspace } = useWorkspace();
  const [packageId, setPackageId] = useState<number>();
  if (!issues?.length) return null;
  return <Alert variant={blocked ? 'danger' : 'warning'}>
    {blocked && <strong>{t('cookingFix')}</strong>}
    {issues.map((issue, index) => <div key={index}>
      {issue.order_id && <span>{t('order')} #{issue.order_id} · </span>}
      {t(labels[issue.code] || 'cookingIssueGeneric')}{' '}
      {issue.product_id && <Link target="_blank" rel="noopener" href={{ pathname: '/products', query: { workspace, editProduct: issue.product_id } }}>{t('product')} #{issue.product_id}</Link>}{' '}
      {issue.package_id && issue.action === 'edit_package' && <Button size="sm" variant="outline-secondary" onClick={() => setPackageId(issue.package_id)}>{t('costingPackagingFormats')} #{issue.package_id}</Button>}{' '}
      {issue.recipe_id && <Link target="_blank" rel="noopener" href={{ pathname: '/recipes', query: { workspace, editRecipe: issue.recipe_id } }}>{t('recipe')} #{issue.recipe_id}</Link>}
    </div>)}
    {packageId && <PackageModal key={workspace} initialId={packageId} show onClose={() => setPackageId(undefined)} onPackageCreated={() => setPackageId(undefined)} />}
  </Alert>;
}

export function FlavorDemand({ plan, input, flavor }: {
  plan: CookingPlan; input?: CookingPlanInput; flavor: CookingFlavorPlan;
}) {
  const { t } = useTranslation('common');
  const demand = flavorDemand(plan, input, flavor.recipe_id);
  const missingYield = flavor.issues?.some(issue => issue.code === 'planned_yield_missing')
    || plan.issues?.some(issue => issue.recipe_id === flavor.recipe_id && issue.code === 'planned_yield_missing')
    || (flavor.base_recipe_ingredient_id && !flavor.suggested_meat_g && !flavor.recipe_snapshot.planned_yield_g);
  return <>
    {demand && <>
      <span>{t('cookingOrdered')}: <b>{displayGrams(demand.ordered)} g</b></span>
      {demand.extra !== '0' && <span>{t('cookingAdditional')}: <b>{displayGrams(demand.extra)} g</b></span>}
      <span>{t('cookingFromStock')}: <b>{displayGrams(demand.stock)} g</b></span>
    </>}
    <span>{t(demand ? 'cookingToCook' : 'cookingTarget')}: <b>{displayGrams(flavor.target_finished_g)} g</b></span>
    {flavor.suggested_meat_g
      ? <span>{t('cookingSuggestedMeat')}: <b>{displayGrams(flavor.suggested_meat_g)} g</b></span>
      : missingYield ? <small>{t('cookingMissingYieldHelp')}</small> : null}
  </>;
}

export function PlanSummary({ plan, previous }: { plan: CookingPlan; previous?: CookingPlan }) {
  const { t } = useTranslation('common');
  const totals = (value: CookingPlan) => value.flavors.map(row => {
    const base = row.recipe_snapshot.ingredients.find(item => item.recipe_ingredient_id === row.base_recipe_ingredient_id);
    return [row.name, base?.name, displayGrams(row.target_finished_g) + ' g', row.suggested_meat_g && displayGrams(row.suggested_meat_g) + ' g'].filter(Boolean).join(' · ');
  }).join(', ');
  const packs = (value: CookingPlan) => value.order_lines?.map(line =>
    '#' + line.order_id + ' · ' + (value.products.find(item => item.id === line.product_id)?.name || '#' + line.product_id) + ' × ' + line.quantity + (line.configuration ? ' ' + portionText(line.configuration) : '')
  ).join(', ');
  const changed = previous && (packs(previous) !== packs(plan) || previous.flavors.length !== plan.flavors.length ||
    previous.flavors.some(old => {
      const next = plan.flavors.find(row => row.recipe_id === old.recipe_id);
      return !next || displayGrams(old.target_finished_g) !== displayGrams(next.target_finished_g)
        || (old.base_recipe_ingredient_id && next.base_recipe_ingredient_id &&
            (old.base_recipe_ingredient_id !== next.base_recipe_ingredient_id ||
             displayGrams(old.suggested_meat_g) !== displayGrams(next.suggested_meat_g)));
    }));
  return <>
    {changed &&
      <Alert variant="info">{t('cookingPrevious')} · {totals(previous)}<div>{packs(previous)}</div></Alert>}
    {!!plan.shopping_list?.length && <section className="my-3">
      <h3 className="h5">{t('oaShopping')}</h3>
      {plan.shopping_list.map(row=><div key={row.ingredient_id}>{row.name} · <strong>{displayGrams(row.quantity_g)} g</strong></div>)}
    </section>}
    {packs(plan) && <p>{packs(plan)}</p>}
    <PlanIssues issues={plan.issues?.filter(issue => issue.code !== 'planned_yield_missing')} />
  </>;
}
