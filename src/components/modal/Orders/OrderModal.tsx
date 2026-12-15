import useSWR from 'swr';
import { workspaceFetcher, workspaceKey } from '../../../utils/workspaceSWR';
import { OrderPortions, portionText } from '../../OrderPortions';
import React from 'react';
import { ProfitPanel } from '../../ProductionProfit';
import ProductComposition from '../../products/ProductComposition';
import { Order, OrderItem, Product } from '../../../types/api';
import { calculatedSnapshot, costSourceLabel, supportedCostSnapshot } from '../../../utils/costing';
import { Modal, Form, Button, FormControl } from 'react-bootstrap';
import { FaTimes } from 'react-icons/fa';
import useTranslation from 'next-translate/useTranslation';
import SelectDropdown from '../../SelectDropdown';
import { useWorkspace } from '../../../utils/workspaceContext';
import { orderEditorIsDirty, orderEditorSnapshot } from '../../../utils/editorDraftState';



interface Client {
  id: number;
  name: string;
  surname: string;
  telegram?: string;
  instagram?: string;
  phone?: string;
  address?: string;
  source: string;
}

interface OrderModalProps {
  orderId?: number;
  patchItem: (index:number, patch:Partial<OrderItem>)=>void;
  products?: Product[];
  show: boolean;
  onClose: () => void;
  onSave: () => void | Promise<void>;
  clientOptions: { value: number, label: string }[];
  productOptions: { value: number, label: string }[];
  statusOptions: { value: string, label: string }[];
  clientId: number | null;
  archivedClientId?: number;
  clientsFailed: boolean;
  retryClients: () => Promise<unknown>;
  status: string;
  comment: string;
  items: OrderItem[];
  setClientId: (clientId: number | null) => void;
  setStatus: (status: string) => void;
  setComment: (comment: string) => void;
  handleProductChange: (index: number, product_id: number) => void;
  handleRefreshItemCost: (index: number) => Promise<void>;
  handleQuantityChange: (index: number, quantity: number) => void;
  handleItemChange: (index: number, field: keyof OrderItem, value: string | number) => void;
  handleRemoveItem: (index: number) => void;
  handleAddItem: () => void;
}

const OrderModal: React.FC<OrderModalProps> = ({
  show, orderId, patchItem,
  onClose,
  onSave,
  clientOptions,
  productOptions,
  products = [],
  statusOptions,
  clientId,
  archivedClientId,
  clientsFailed,
  retryClients,
  status,
  comment,
  items,
  setClientId,
  setStatus,
  setComment,
  handleProductChange,
  handleRefreshItemCost,
  handleQuantityChange,
  handleItemChange,
  handleRemoveItem,
  handleAddItem
}) => {
  const { t } = useTranslation('common');
  const { selectedCurrency, selectedWorkspaceId } = useWorkspace();
  const titleId = React.useId();
  const baseline = React.useRef<string | null>(null);
  const draftValues = { clientId, status, comment, items };
  const [isBusy, setIsBusy] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const availableClients = archivedClientId
    ? [{ value: archivedClientId, label: t('archivedOrderClient', { id: archivedClientId }) },
      ...clientOptions.filter(option => option.value !== archivedClientId)]
    : clientOptions;
  const selectedClient = availableClients.find(option => option.value === clientId);
  const [openLine,setOpenLine] = React.useState<number|null>(null);
  const [stale,setStale] = React.useState(false);
  const {data:currentOrder} = useSWR<Order>(workspaceKey('/api/orders/'+orderId,selectedWorkspaceId,stale && !!orderId && show), workspaceFetcher);
  const pricesValid = items.every(item => Number.isFinite(item.price) && item.price >= 0);
  const costsValid = items.every(item => Number.isFinite(item.cost_price) && item.cost_price >= 0);
  const saveOrder = async () => {
    if (items.some(i=>i.price===0) && !window.confirm(t('oaFree'))) return;
    setSaveError('');
    try { await onSave(); }
    catch (error) {
      const failure = error as {code?:string;status?:number};
      setStale(failure.code==='order_changed');
      setSaveError(t(failure.code==='order_changed' ? 'oaStale' : failure.code==='configuration_locked' ? 'oaLocked'
        : failure.status===409 ? 'costingQuoteChanged' : 'failedToSaveOrder'));
    }
  };
  const busy = React.useRef(false);
  const operationVersion = React.useRef(0);
  const previousWorkspace = React.useRef(selectedWorkspaceId);

  const runOperation = async (operation: () => void | Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    const version = ++operationVersion.current;
    setIsBusy(true);
    try { await operation(); }
    finally {
      if (operationVersion.current === version) {
        busy.current = false;
        setIsBusy(false);
      }
    }
  };

  React.useEffect(() => {
    if (show && baseline.current == null) {
      baseline.current = orderEditorSnapshot(draftValues);
    }
    if (!show) {
      baseline.current = null; setOpenLine(null); setStale(false);
      setSaveError('');
      operationVersion.current++;
      busy.current = false;
      setIsBusy(false);
    }
  }, [show, clientId, status, comment, items]);

  React.useEffect(() => {
    if (previousWorkspace.current !== selectedWorkspaceId) {
      previousWorkspace.current = selectedWorkspaceId;
      operationVersion.current++;
      busy.current = false;
      setIsBusy(false);
      onClose();
    }
  }, [selectedWorkspaceId, onClose]);

  React.useEffect(() => () => { operationVersion.current++; }, []);
  const closeWhenIdle = () => {
    if (busy.current) return;
    if ((openLine!=null || orderEditorIsDirty(baseline.current, draftValues)) && !window.confirm(t('uiDiscardUnsaved'))) return;
    onClose();
  };

  return (
    <Modal show={show} onHide={closeWhenIdle} backdrop={isBusy ? "static" : true} keyboard={!isBusy} size="lg" className="ui-workflow-modal" aria-labelledby={titleId}>
      <Modal.Header closeButton={!isBusy} closeLabel={t('close')}>
        <Modal.Title id={titleId}>{t('orderDetails')}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Form>
          <fieldset disabled={isBusy} aria-busy={isBusy}>
          <SelectDropdown
            isDisabled={isBusy}
            options={availableClients}
            value={selectedClient ?? null}
            onChange={option => setClientId(option?.value || null)}
            placeholder={t('chooseClient')}
            label={t('client')}
            isClearable
            required
          />

          {archivedClientId && clientId === archivedClientId && <p className="small text-muted">{t('keepArchivedClient')}</p>}
          {(clientsFailed || (clientId && !selectedClient)) && (
            <div role="alert" className="alert alert-warning mt-2">
              {clientsFailed ? t('uiOrderReferencesUnavailable') : t('missingOrderClient')}
              <Button type="button" size="sm" variant="outline-secondary" className="ms-2"
                onClick={() => void runOperation(async () => { await retryClients(); })}>{t('tryAgain')}</Button>
            </div>
          )}
          <Form.Group controlId="commentTextarea" className="mt-4">
            <Form.Label>{t('comment')}</Form.Label>
            <Form.Control
              as="textarea"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={t('orderCommentPlaceholder')}
            />
          </Form.Group>

          <div className="mt-4">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h5 className="mb-0">{t('products')}</h5>
              <Button variant="primary" onClick={handleAddItem}>
                + {t('addProduct')}
              </Button>
            </div>

            <div className="order-items-list">
              {items.map((item, index) => (
                <div key={index} className="order-item-card">
                  <div className="order-item-header">
                    <span className="text-secondary small">Item {index + 1}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={openLine!=null} aria-label={t("delete")} onClick={() => handleRemoveItem(index)}
                    >
                      <FaTimes />
                    </Button>
                  </div>

                  <div className="order-item-body">
                    <div className="form-row">
                      <Form.Group className="flex-1">
                        <SelectDropdown
                          isDisabled={isBusy || openLine!=null}
                          options={productOptions}
                          value={item.product_id > 0 ? (productOptions.find(option => option.value === item.product_id) ?? { value: item.product_id, label: t('costingUnavailableProduct', { id: item.product_id }) }) : null}
                          onChange={option => handleProductChange(index, option?.value || 0)}
                          placeholder={t('selectProduct')}
                          label={t('product')}
                          isSearchable
                          isClearable
                          required
                        />
                      </Form.Group>

                      <Form.Group className="quantity-group">
                        <Form.Label>{t('quantity')}</Form.Label>
                        <FormControl
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={e => handleQuantityChange(index, parseInt(e.target.value) || 1)}
                        />
                      </Form.Group>
                    </div>

                    <div className="form-row">
                      <Form.Group className="flex-1">
                        <Form.Label>{t('oaUnit')}</Form.Label>
                        <FormControl
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={t('oaUnit')}
                          disabled={!item.product_id}
                          onChange={event => handleItemChange(index,'price',event.target.value.trim()?Number(event.target.value):NaN)}
                          value={Number.isFinite(item.price) ? item.price : ''}
                        />
                        {item.product_id>0 && Number.isFinite(item.price) && <div className="small my-1">
                          {t('totalPrice')} · {(item.price*item.quantity).toFixed(2)} {selectedCurrency}
                          {item.reference_price!=null && <>
                            <div>{t('oaCatalogue')} · {item.reference_price} {selectedCurrency}</div>
                            {item.price!==item.reference_price && <>
                              <div>{t('pc_discount')} · {((item.reference_price-item.price)*item.quantity).toFixed(2)} {selectedCurrency}</div>
                              <Button variant="outline-secondary" size="sm" onClick={()=>patchItem(index,{price:item.reference_price})}>{t('oaRestore')}</Button>
                            </>}
                          </>}
                        </div>}
                        {item.product_id > 0 && (item.price === 0
                          ? <Form.Text>{t('orderFreeLine')}</Form.Text>
                          : (!Number.isFinite(item.price) || item.price < 0) && <Form.Text className="text-danger">{t('orderPriceMissing')}</Form.Text>)}
                      </Form.Group>

                    </div>
                    <details className="my-2">
                      <summary>{t('costPrice')} · {Number.isFinite(item.cost_price)? item.cost_price : '—'} {selectedCurrency}</summary>
                      <Form.Group className="flex-1">
                        <Form.Label>{t('costPrice')}</Form.Label>
                        <FormControl
                          type="number"
                          min="0"
                          step="0.01"
                          readOnly={!!item.quote_token || !!item.configuration || !supportedCostSnapshot(item.cost_snapshot) || calculatedSnapshot(item.cost_snapshot) || item.cost_source === 'recipe' || item.cost_source === 'assortment'}
                          value={Number.isFinite(item.cost_price) ? item.cost_price : ''}
                          onChange={event => handleItemChange(index, 'cost_price', event.target.value.trim() ? Number(event.target.value) : Number.NaN)}
                        />
                      </Form.Group>
                    </details>
                    {item.product_id>0 && (openLine==null || openLine===index) &&
                      <OrderPortions assortment={products.find(p=>p.id===item.product_id)?.product_type==="assortment"} key={item.product_id} item={item} editing={openLine===index}
                        toggle={open=>setOpenLine(open?index:null)} apply={patch=>patchItem(index,patch)} />}
                    {!supportedCostSnapshot(item.cost_snapshot) && <p className="small text-warning">{t('productSnapshotReadOnly')}</p>}
                    {!item.configuration && <ProductComposition product={products.find(product => product.id === item.product_id)} snapshot={item.cost_snapshot} historical={Boolean(item.cost_snapshot || (item.id && !item.cost_source))} />}
                    <p className="small text-secondary mb-1">{item.id && !item.cost_source ? t('costingSavedOrderCost') : t('costingCurrentEstimate')} · {costSourceLabel(item.cost_snapshot?.source || item.cost_source, t)}</p>
                    {!item.configuration && !item.quote_token && !item.cost_snapshot && (item.cost_source === 'recipe' || item.cost_source === 'assortment') && <Button size="sm" variant="outline-secondary" onClick={() => void runOperation(() => handleRefreshItemCost(index))}>{t('costingRefreshEstimate')}</Button>}
                  </div>
                </div>
              ))}

              {items.length === 0 && (
                <div className="text-center py-4">
                  <p className="text-tertiary">{t('noProductsAdded')}</p>
                </div>
              )}
            </div>
          </div>
          </fieldset>
        </Form>
        {show && orderId && !orderEditorIsDirty(baseline.current,draftValues) && <ProfitPanel order={orderId}/>}
      </Modal.Body>
      <Modal.Footer>
        {saveError && <div role="alert" className="alert alert-danger w-100">{saveError}
          {stale && currentOrder && <details>
            <summary>#{currentOrder.id} · {t(currentOrder.status)}</summary>
            <div>{currentOrder.comment}</div>
            {currentOrder.items.map(i=><div key={i.id}>{products.find(p=>p.id===i.product_id)?.name || '#'+i.product_id} · {i.quantity} × {i.price} {selectedCurrency} {portionText(i.configuration)}</div>)}
          </details>}
        </div>}
        {items.length > 0 && pricesValid && costsValid && (
          <div className="order-summary me-auto">
            <div className="summary-row">
              <span className="summary-label">{t('totalPrice')}:</span>
              <span className="summary-value fw-bold">
                {items.reduce((sum, item) => sum + (item.price * item.quantity), 0).toFixed(2)} {selectedCurrency || ''}
              </span>
            </div>
            {(!orderId || orderEditorIsDirty(baseline.current,draftValues)) && <div className="summary-row">
              <span>{t('pc_estimated_profit')}</span>
              <span>{items.reduce((sum,i)=>sum+(i.price-i.cost_price)*i.quantity,0).toFixed(2)} {selectedCurrency}</span>
            </div>}
          </div>
        )}
        <Button variant="outline-secondary" className="me-2" onClick={closeWhenIdle} disabled={isBusy}>
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          onClick={() => void runOperation(saveOrder)}
          disabled={stale || openLine!=null || isBusy || items.length === 0 || !selectedClient || !pricesValid || !costsValid || (clientsFailed && clientId !== archivedClientId) || items.some(item => !supportedCostSnapshot(item.cost_snapshot) || !item.product_id)}
        >
          {t('saveChanges')}
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

export default React.memo(OrderModal);
