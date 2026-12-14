import React, { useState, useEffect, useId, useRef } from 'react';
import { Modal, Form, Button, ListGroup, Alert, Spinner } from 'react-bootstrap';
import { FaCalculator } from 'react-icons/fa';
import { Recipe, RecipeIngredient } from '../../types/api';
import SelectDropdown from '../SelectDropdown';
import { useWorkspace } from '../../utils/workspaceContext';
import { cookingApiFor, isSupportedMassUnit, normalizeMassQuantityToGrams, parseRecipeQuantity } from '../../utils/cooking';

interface RecipeCalculatorProps { show: boolean; onHide: () => void; recipe: Recipe; t: (key: string) => string }
type CalculatorRow = { id: number; ingredient_id?: number; type?: string; quantity: string; unit: string; ingredient?: { name: string } };
const calculatorRowKey = (item: CalculatorRow) => JSON.stringify([item.ingredient_id, item.id, item.unit, item.type || '']);

const RecipeCalculator: React.FC<RecipeCalculatorProps> = ({ show, onHide, recipe, t }) => {
  const titleId = `recipe-calculator-modal-title-${useId()}`;
  const { selectedWorkspace, selectedWorkspaceId } = useWorkspace();
  const cookingEnabled = selectedWorkspace?.capabilities?.cooking_v1 === true;
  const ingredients = recipe?.recipe_ingredients || recipe?.ingredients || [];
  const baseOptions = ingredients.filter(item => item.ingredient?.type?.toLowerCase() === 'base' && isSupportedMassUnit(item.unit)).map(item => ({ value: item.id, label: `${item.ingredient?.name || t('unknownIngredient')} · ${item.quantity} ${item.unit}` }));
  const recipeContentSignature = JSON.stringify([
    recipe?.id,
    recipe?.name,
    recipe?.planned_yield_g,
    ingredients.map(item => [item.id, item.recipe_id, item.ingredient_id, item.quantity, item.unit, item.ingredient?.name, item.ingredient?.type]).sort((a, b) => Number(a[0]) - Number(b[0])),
  ]);
  const recipeScopeSignature = JSON.stringify([selectedWorkspaceId, cookingEnabled, recipe?.id]);
  const [baseIngredientId, setBaseIngredientId] = useState<number | null>(null);
  const [baseWeight, setBaseWeight] = useState('');
  const [calculatedIngredients, setCalculatedIngredients] = useState<CalculatorRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState(false);
  const baseIngredient = ingredients.find(item => item.id === baseIngredientId) || null;
  const currentRecipeData = useRef({ ingredients, baseOptions });
  currentRecipeData.current = { ingredients, baseOptions };
  const previewInput = JSON.stringify([show, selectedWorkspaceId, cookingEnabled, recipe?.id, recipeContentSignature, baseIngredientId, parseRecipeQuantity(baseWeight)]);
  const currentPreviewInput = useRef(previewInput);
  currentPreviewInput.current = previewInput;
  const previousRecipe = useRef<{ scope: string; content: string } | null>(null);

  useEffect(() => {
    const previous = previousRecipe.current;
    if (previous?.scope === recipeScopeSignature && previous.content === recipeContentSignature) return;
    const sameRecipe = previous?.scope === recipeScopeSignature;
    previousRecipe.current = { scope: recipeScopeSignature, content: recipeContentSignature };

    const currentIngredients = currentRecipeData.current.ingredients;
    const currentBaseOptions = currentRecipeData.current.baseOptions;
    const currentSelectionIsValid = sameRecipe && currentBaseOptions.some(option => option.value === baseIngredientId);
    const nextBaseId = currentSelectionIsValid ? baseIngredientId : currentBaseOptions.length === 1 ? currentBaseOptions[0].value : null;
    const selectedBase = currentIngredients.find(item => item.id === nextBaseId);
    setBaseIngredientId(nextBaseId);
    if (!currentSelectionIsValid || !sameRecipe) {
      setBaseWeight(selectedBase ? normalizeMassQuantityToGrams(parseRecipeQuantity(selectedBase.quantity), selectedBase.unit) || '' : '');
    }
    setCalculatedIngredients(cookingEnabled ? [] : currentIngredients);
    setServerError(false);
    setLoading(false);
  }, [recipeScopeSignature, recipeContentSignature, baseIngredientId, baseWeight, cookingEnabled]);

  useEffect(() => {
    setLoading(false);
    setServerError(false);
    setCalculatedIngredients(cookingEnabled ? [] : ingredients);
  }, [recipe?.id, selectedWorkspaceId, show, cookingEnabled]);

  useEffect(() => {
    if (!recipe || !baseIngredient || cookingEnabled) return;
    const originalWeight = normalizeMassQuantityToGrams(parseRecipeQuantity(baseIngredient.quantity), baseIngredient.unit);
    const newWeight = parseRecipeQuantity(baseWeight);
    const ratio = originalWeight && newWeight ? Number(newWeight) / Number(originalWeight) : 0;
    if (!Number.isFinite(ratio) || ratio <= 0) {
      setCalculatedIngredients([]);
      return;
    }
    setCalculatedIngredients(ingredients.map((item: RecipeIngredient) => {
      const scaled = Number(parseRecipeQuantity(item.quantity)) * ratio;
      const quantity = Number.isFinite(scaled) && scaled > 0
        ? (scaled < 0.01 ? String(Number(scaled.toPrecision(3))) : scaled.toFixed(2))
        : '—';
      return { ...item, quantity };
    }));
  }, [baseWeight, baseIngredient, recipe, cookingEnabled, show]);

  const validWeight = baseIngredient && parseRecipeQuantity(baseIngredient.quantity) && parseRecipeQuantity(baseWeight);

  const previewOnServer = async () => {
    if (!baseIngredientId || !validWeight) return;
    const requestInput = previewInput;
    const body = { recipe_id: recipe.id, prepared_meat_g: parseRecipeQuantity(baseWeight), flavors: [{ recipe_id: recipe.id, actual_meat_g: parseRecipeQuantity(baseWeight), base_recipe_ingredient_id: baseIngredientId }] };
    setLoading(true); setServerError(false);
    try {
      const result: any = await cookingApiFor(selectedWorkspaceId).preparationPreview(body);
      if (currentPreviewInput.current !== requestInput) return;
      const flavor = result.flavors?.[0];
      setCalculatedIngredients((flavor?.ingredients || []).map((item: any) => ({ id: item.recipe_ingredient_id, ingredient_id: item.ingredient_id, type: item.type, quantity: item.quantity, unit: item.unit, ingredient: { name: item.name } })));
    } catch { if (currentPreviewInput.current === requestInput) setServerError(true); }
    finally { if (currentPreviewInput.current === requestInput) setLoading(false); }
  };

  if (!recipe) return null;

  return <Modal show={show} onHide={onHide} centered className="ui-workflow-modal" aria-labelledby={titleId}>
    <Modal.Header closeButton closeLabel={t('close')}><Modal.Title id={titleId}><FaCalculator className="me-2" />{t('recipeCalculator')} - {recipe.name}</Modal.Title></Modal.Header>
    <Modal.Body>
      {baseOptions.length > 1 && <Form.Group className="mb-3"><Form.Label>{t('cookingBaseIngredient')}</Form.Label><SelectDropdown options={baseOptions} value={baseOptions.find(option => option.value === baseIngredientId) || null} onChange={(option: {value:number}|null) => { const selected = ingredients.find(item => item.id === option?.value); setBaseIngredientId(option?.value ?? null); setBaseWeight(selected ? normalizeMassQuantityToGrams(parseRecipeQuantity(selected.quantity), selected.unit) || '' : ''); setCalculatedIngredients([]); setServerError(false); setLoading(false); }} placeholder={t('cookingChooseBase')} /></Form.Group>}
      {baseOptions.length === 0 && <Alert variant="warning">{t('cookingBaseNotAvailable')}</Alert>}
      {baseIngredient && <Form.Group className="mb-3" controlId={`${titleId}-base-weight`}><Form.Label>{t('recipeCalculatorBaseWeight')}: <strong>{baseIngredient.ingredient?.name || t('unknownIngredient')}</strong></Form.Label><Form.Control inputMode="decimal" value={baseWeight} onChange={event => { setBaseWeight(event.target.value); if (cookingEnabled) setCalculatedIngredients([]); setServerError(false); setLoading(false); }} placeholder={t('enterNewWeight')} /></Form.Group>}
      {baseIngredient && !validWeight && <Alert variant="warning">{t('validQuantityRequired')}</Alert>}
      {cookingEnabled && <div className="d-flex justify-content-end mb-3"><Button disabled={loading || !baseIngredientId || !validWeight} onClick={() => void previewOnServer()}>{loading ? <Spinner size="sm" className="me-2" /> : null}{t('cookingPreviewMarinade')}</Button></div>}
      {serverError && <Alert variant="danger" role="alert">{t('cookingPreparationPreviewError')}</Alert>}
      <ListGroup>{calculatedIngredients.map(ingredient => <ListGroup.Item key={calculatorRowKey(ingredient)}><div className="d-flex justify-content-between align-items-center"><span>{ingredient.ingredient?.name || t('unknownIngredient')}</span><span>{ingredient.quantity} {ingredient.unit}</span></div></ListGroup.Item>)}</ListGroup>
    </Modal.Body>
    <Modal.Footer><Button variant="secondary" onClick={onHide}>{t('close')}</Button></Modal.Footer>
  </Modal>;
};

export default React.memo(RecipeCalculator);
