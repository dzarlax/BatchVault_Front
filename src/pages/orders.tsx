import { portionText } from '../components/OrderPortions';
import { useSavedOrderRead } from '../hooks/useSavedOrderRead';
import { refreshOrderItemEstimate } from '../utils/orderHelpers';
import { effectiveProductCost, costIssues, invalidateCosting } from '../utils/costing';
import React, { useState, useMemo, useCallback } from "react";
import useSWR from "swr";
import fetcher from "../utils/fetcher";
import useTranslation from "next-translate/useTranslation";
import { Table, Button } from "react-bootstrap";
import { SingleValue } from 'react-select';
import TableSkeleton from '../components/skeletons/TableSkeleton';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import { StatusBadge } from '../components/StatusBadge';
import SelectDropdown from '../components/SelectDropdown';
import OrderModal from "../components/modal/Orders/OrderModal";
import ClientModal from "../components/modal/Orders/ClientModal";
import StatusModal from "../components/modal/Orders/StatusModal";
import DeleteModal from "../components/modal/Orders/DeleteModal";
import { useRouter } from 'next/router';
import { useAuth } from '../utils/authContext';
import { useNotification } from '../hooks/useNotification';
import { Order, OrderItem, Client, Product, ORDER_STATUSES } from '../types/api';
import { FaSync, FaPencilAlt, FaTrash, FaPlus, FaShoppingCart, FaFire } from "react-icons/fa";
import { useWorkspace } from '../utils/workspaceContext';
import { refreshOrderViews, workspaceFetcher, workspaceKey } from '../utils/workspaceSWR';
import { ClearFiltersButton, FilterBar } from '../components/filters/FilterBar';

const Orders = () => {
  const { t } = useTranslation("common");
  const { auth } = useAuth();
  const { selectedWorkspaceId, selectedCurrency, isWorkspaceReady, selectedWorkspace } = useWorkspace();
  const { success, error: showError } = useNotification();
  const { readSavedOrder, savedOrderWarning } = useSavedOrderRead(selectedWorkspaceId);
  const router = useRouter();

  const { data: ordersData, mutate: mutateOrders, error: ordersError } = useSWR<Order[]>(
    workspaceKey("/api/orders", selectedWorkspaceId, auth.isAuthenticated && isWorkspaceReady),
    workspaceFetcher
  );
  const { data: clientsData, mutate: mutateClients, error: clientsError } = useSWR<Client[]>(
    workspaceKey("/api/clients", selectedWorkspaceId, auth.isAuthenticated && isWorkspaceReady),
    workspaceFetcher
  );
  const { data: productsData, mutate: mutateProducts, error: productsError } = useSWR<Product[]>(
    workspaceKey("/api/products", selectedWorkspaceId, auth.isAuthenticated && isWorkspaceReady),
    workspaceFetcher
  );

  const orders = ordersData ?? [];
  const clients = clientsData ?? [];
  const products = productsData ?? [];

  const [clientId, setClientId] = useState<number | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [comment, setComment] = useState<string>("");
  const [showOrderModal, setShowOrderModal] = useState<boolean>(false);
  const [showClientModal, setShowClientModal] = useState<boolean>(false);
  const [showStatusModal, setShowStatusModal] = useState<boolean>(false);
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [showCreateOrderModal, setShowCreateOrderModal] = useState<boolean>(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [statusOrderId, setStatusOrderId] = useState<number | null>(null);
  const [deleteOrderId, setDeleteOrderId] = useState<number | null>(null);
  const [status, setStatus] = useState<string>("");
  const [selectedStatus, setSelectedStatus] = useState<SingleValue<{ value: string; label: string }> | null>(null);
  const [selectedClientFilter, setSelectedClientFilter] = useState<SingleValue<{ value: number; label: string }> | null>(null);

  const statusOptions = useMemo(() => ORDER_STATUSES.map(status => ({
    value: status.value,
    label: t(status.value),
  })), [t]);

  const filteredOrders = useMemo(() => {
    let filtered = orders;

    if (selectedStatus) {
      filtered = filtered.filter((order) => order.status === selectedStatus.value);
    }

    if (selectedClientFilter) {
      filtered = filtered.filter((order) => order.client_id === selectedClientFilter.value);
    }

    return filtered;
  }, [selectedStatus, selectedClientFilter, orders]);

  const handleEditOrder = useCallback((order: Order) => {
    setEditingOrder(order);
    setClientId(order.client_id);
    setStatus(order.status);
    setComment(order.comment || "");
    setItems(
      order.items
        ? order.items.map((item) => ({
            configuration: item.configuration, reference_price: item.reference_price,
            id: item.id, cost_snapshot: item.cost_snapshot,
            product_id: item.product_id,
            quantity: item.quantity,
            price: item.price,
            cost_price: item.cost_price,
          }))
        : []
    );
    setShowOrderModal(true);
  }, [t]);

  const handleCloseOrderModal = () => {
    setEditingOrder(null);
    setClientId(null);
    setStatus("");
    setComment("");
    setItems([]);
    setShowOrderModal(false);
    setShowCreateOrderModal(false);
  };

  const handleSaveOrderChanges = async () => {
    const context = activeCostWorkspace.current;
    const workspace = context.workspace;
    try {
      const token = localStorage.getItem('token');
      if (!token) {
          router.push('/auth/signin');
          return;
      }
      const order = { client_id: clientId, status, comment, items, expected_updated_at: editingOrder?.updated_at || undefined };

      if (editingOrder) {
        await fetcher(`/api/orders/${editingOrder.id}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            'Authorization': `Bearer ${token}`,
            ...(workspace ? { 'X-Workspace-ID': workspace } : {}),
          },
          body: JSON.stringify(order),
        });
        void refreshOrderViews(workspace);
        if (activeCostWorkspace.current !== context) return;
        const readSucceeded = await readSavedOrder(editingOrder.id);
        if (activeCostWorkspace.current !== context) return;
        if (!readSucceeded) {
          handleCloseOrderModal();
          return;
        }
      } else {
        await fetcher("/api/orders", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            'Authorization': `Bearer ${token}`,
            ...(workspace ? { 'X-Workspace-ID': workspace } : {}),
          },
          body: JSON.stringify(order),
        });
        void refreshOrderViews(workspace);
        if (activeCostWorkspace.current !== context) return;
      }

      handleCloseOrderModal();
      success(editingOrder ? t('orderUpdated') : t('orderCreated'));
    } catch (error) {
      if (activeCostWorkspace.current !== context) return;
      await invalidateCosting(workspace);
      if (activeCostWorkspace.current !== context) return;
      if ((error as { status?: number })?.status === 400) void Promise.allSettled([mutateClients(), mutateOrders()]);
      throw error;
    }
  };

  const handleCreateOrder = async () => {
    const context = activeCostWorkspace.current;
    const workspace = context.workspace;
    try {
      const token = localStorage.getItem('token');
      if (!token) {
          router.push('/auth/signin');
          return;
      }
      const order = { client_id: clientId, status: "new", comment, items };

      await fetcher("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          'Authorization': `Bearer ${token}`,
            ...(workspace ? { 'X-Workspace-ID': workspace } : {}),
        },
        body: JSON.stringify(order),
      });
      void refreshOrderViews(workspace);
      if (activeCostWorkspace.current !== context) return;
      setClientId(null);
      setComment("");
      setItems([]);
      setShowCreateOrderModal(false);
      success(t('orderCreated'));
    } catch (error) {
      if (activeCostWorkspace.current !== context) return;
      await invalidateCosting(workspace);
      if (activeCostWorkspace.current !== context) return;
      if ((error as { status?: number })?.status === 400) void Promise.allSettled([mutateClients(), mutateOrders()]);
      throw error;
    }
  };

  const handleItemChange = (
    index: number,
    field: keyof OrderItem,
    value: string | number
  ) => {
    const updatedItems = [...items];
    updatedItems[index] = { ...updatedItems[index], [field]: value };
    setItems(updatedItems);
  };

  const handleAddItem = () => {
    setItems([...items, { product_id: 0, quantity: 1, price: 0, cost_price: 0 }]);
  };

  const handleProductChange = (index: number, product_id: number) => {
    const product = products.find((p) => p.id === product_id);
    if (product) {
      const updatedItems = [...items];
      const original = editingOrder?.items.find(row => row.id === items[index].id);
      if (original && original.product_id === product_id) {
        updatedItems[index] = { configuration: original.configuration, reference_price: original.reference_price, id: original.id, product_id: original.product_id, quantity: updatedItems[index].quantity, price: original.price, cost_price: original.cost_price, cost_snapshot: original.cost_snapshot };
        setItems(updatedItems);
        return;
      }
      const cost = effectiveProductCost(product);
      if (cost == null) { showError(costIssues(product.cost_estimate, t)); return; }
      updatedItems[index] = { id: updatedItems[index].id, quantity: updatedItems[index].quantity, reference_price: product.price, product_id, price: product.price, cost_price: cost, cost_snapshot: undefined, cost_source: product.cost_mode || 'manual' };
      setItems(updatedItems);
    }
  };

  const activeCostWorkspace = React.useRef({ workspace: selectedWorkspaceId });
  React.useEffect(() => {
    activeCostWorkspace.current = { workspace: selectedWorkspaceId };
    return () => { activeCostWorkspace.current = { workspace: null }; };
  }, [selectedWorkspaceId]);
  const handleRefreshItemCost = async (index: number) => {
    const item = items[index];
    if (!item || item.cost_snapshot || !selectedWorkspaceId) return;
    const context = activeCostWorkspace.current;
    const workspace = context.workspace;
    try {
      const patch = await refreshOrderItemEstimate(item, productId => fetcher(`/api/products/${productId}`, { headers: { 'X-Workspace-ID': workspace } }), t);
      if (activeCostWorkspace.current !== context) return;
      setItems(current => current.map((row, i) =>
        i === index && row.id === item.id && row.product_id === item.product_id && !row.cost_snapshot ? { ...row, ...patch } : row
      ));
    } catch (error) {
      if (activeCostWorkspace.current === context) showError(t('costingRefreshFailed'));
    }
  };

  const handleQuantityChange = (index: number, quantity: number) => {
    const updatedItems = [...items];
    updatedItems[index] = { ...updatedItems[index], quantity };
    setItems(updatedItems);
  };

  const handleRemoveItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const handleClientClick = (client: Client) => {
    setSelectedClient(client);
    setShowClientModal(true);
  };

  const handleCloseClientModal = () => {
    setSelectedClient(null);
    setShowClientModal(false);
  };

  const handleChangeStatus = (orderId: number) => {
    const order = orders.find((order) => order.id === orderId);
    if (order) {
      setStatus(order.status);
    }
    setStatusOrderId(orderId);
    setShowStatusModal(true);
  };

  const handleSaveStatusChange = async () => {
    const context = activeCostWorkspace.current;
    const workspace = context.workspace;
    if (!workspace) return;
    try {
      const token = localStorage.getItem('token');
      if (!token) {
          router.push('/auth/signin');
          return;
      }
      if (!statusOrderId || !status) return;

      await fetcher(`/api/orders/${statusOrderId}/status`, {
        method: "PUT",
        headers: {
          'X-Workspace-ID': workspace,
          "Content-Type": "application/json",
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      void refreshOrderViews(workspace);
      if (activeCostWorkspace.current !== context) return;
      setStatusOrderId(null);
      setShowStatusModal(false);
      success(t('statusUpdated'));
    } catch (error) {
      if (activeCostWorkspace.current !== context) return;
      showError(t('failedToUpdateStatus'));
    }
  };

  const handleDeleteOrder = (orderId: number) => {
    setDeleteOrderId(orderId);
    setShowDeleteModal(true);
  };

  const handleConfirmDelete = async () => {
    const context = activeCostWorkspace.current;
    const workspace = context.workspace;
    if (!workspace) return;
    try {
      const token = localStorage.getItem('token');
      if (!token) {
          router.push('/auth/signin');
          return;
      }
      if (!deleteOrderId) return;

      await fetcher(`/api/orders/${deleteOrderId}`, {
        method: "DELETE",
        headers: {
          'X-Workspace-ID': workspace,
          "Content-Type": "application/json",
          'Authorization': `Bearer ${token}`,
        },
      });
      void refreshOrderViews(workspace);
      if (activeCostWorkspace.current !== context) return;
      setDeleteOrderId(null);
      setShowDeleteModal(false);
      success(t('orderDeleted'));
    } catch (error) {
      if (activeCostWorkspace.current !== context) return;
      showError(t('failedToDeleteOrder'));
    }
  };

  const renderOrderClient = (order: Order, fullName = false) => {
    if (order.client_archived) return t('archivedOrderClient', { id: order.client_id });
    const client = clients.find(row => row.id === order.client_id);
    if (!client) return t('unknownClient');
    return <button type="button" className="btn-link" onClick={() => handleClientClick(client)}>
      {fullName ? `${client.name} ${client.surname || ''}`.trim() : client.name}
    </button>;
  };

  const clientOptions = clients.map((client) => ({
    value: client.id,
    label: `${client.name} ${client.surname}`,
  }));

  const productOptions = products.map((product) => ({
    value: product.id,
    label: product.name,
  }));

  const clearFilters = () => {
    setSelectedStatus(null);
    setSelectedClientFilter(null);
  };

  const hasActiveFilters = selectedStatus || selectedClientFilter;
  const isLoading = !ordersData && !ordersError;
  const referencesUnavailable = !clientsData || !productsData || Boolean(clientsError || productsError);
  const hasReadError = ordersError || clientsError || productsError;
  const totalsForOrder = (order: Order) => {
    const items = order.items ?? [];
    const revenue = items.every(item => Number.isFinite(item.price) && item.price >= 0)
      ? items.reduce((sum, item) => sum + item.price * item.quantity, 0) : Number.NaN;
    const cost = items.reduce((sum, item) => sum + item.cost_price * item.quantity, 0);
    const profit = revenue - cost;
    return { revenue, cost, profit };
  };

  const formatCurrency = (value: number) => {
    if (!Number.isFinite(value)) return '—';
    return `${value.toFixed(2)} ${selectedCurrency || ''}`;
  };

  return (
    <div className="page-container">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title d-flex align-items-center gap-3">
            <FaShoppingCart className="text-primary" />
            {t('orders')}
          </h1>
          {!isLoading && (
            <p className="page-subtitle">
              {t('total')}: {orders.length} {t('orders').toLowerCase()}
              {hasActiveFilters && (
                <span className="text-tertiary"> / {filteredOrders.length} {t('filtered').toLowerCase()}</span>
              )}
            </p>
          )}
        </div>
        {selectedWorkspace?.capabilities?.cooking_v1 === true && <Button className="btn btn-outline-primary me-2" onClick={() => void router.push('/cooking')}>
          <FaFire className="me-2" aria-hidden="true" />{t('cookingTitle')}
        </Button>}
        <Button
          className="btn btn-primary"
          disabled={referencesUnavailable}
          onClick={() => {
            setClientId(null);
            setStatus("new");
            setComment("");
            setItems([{ product_id: 0, quantity: 1, price: 0, cost_price: 0 }]);
            setShowCreateOrderModal(true);
          }}
        >
          <FaPlus className="me-2" />
          {t('createOrder')}
        </Button>
      </div>

      {/* Filter Section */}
      <FilterBar mobileCollapsible activeCount={[selectedStatus, selectedClientFilter].filter(Boolean).length} summary={[selectedStatus?.label, selectedClientFilter?.label].filter(Boolean).join(' · ')} onClear={clearFilters}>
        <div className="filter-group">
          <SelectDropdown
            options={statusOptions}
            value={selectedStatus}
            onChange={setSelectedStatus}
            placeholder={t('allStatuses')}
            isClearable
            label={t('status')}
          />
        </div>
        <div className="filter-group">
          <SelectDropdown
            options={clientOptions}
            isDisabled={!clientsData || Boolean(clientsError)}
            value={selectedClientFilter}
            onChange={setSelectedClientFilter}
            placeholder={t('allClients')}
            isClearable
            label={t('client')}
          />
        </div>
        <ClearFiltersButton
          label={t('clear')}
          onClick={clearFilters}
          visible={!!hasActiveFilters}
        />
      </FilterBar>

      {savedOrderWarning}
      {hasReadError && <ErrorState message={t(referencesUnavailable && !ordersError ? 'uiOrderReferencesUnavailable' : 'failedToLoadOrders')} compact={Boolean(ordersData)} onRetry={() => { void Promise.allSettled([mutateOrders(), mutateClients(), mutateProducts()]); }} />}

      {/* Orders Table */}
      {!ordersData && ordersError ? null : isLoading ? (
        <TableSkeleton rows={10} columns={10} />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          type="orders"
          message={t(hasActiveFilters ? 'noOrdersFound' : 'noOrders')}
          actionLabel={hasActiveFilters ? t('clear') : !referencesUnavailable ? t('createOrder') : undefined}
          onAction={hasActiveFilters ? clearFilters : () => {
            setClientId(null);
            setStatus("new");
            setComment("");
            setItems([{ product_id: 0, quantity: 1, price: 0, cost_price: 0 }]);
            setShowCreateOrderModal(true);
          }}
        />
      ) : (
        <>
        <div className="table-responsive orders-table-wrap orders-desktop-table">
          <Table className="table orders-table">
            <thead>
              <tr>
                <th>{t('id')}</th>
                <th>{t('client')}</th>
                <th>{t('status')}</th>
                <th>{t('date')}</th>
                <th>{t('items')}</th>
                <th>{t('total')}</th>
                <th>{t('cost')}</th>
                <th>{t('pc_estimated_profit')}</th>
                <th className="text-end">{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => (
                <tr key={order.id}>
                  <td className="text-secondary">#{order.id}</td>
                  <td>
                    {renderOrderClient(order)}
                  </td>
                  <td>
                    <StatusBadge
                      status={t(order.status)}
                      variant={
                        order.status === 'new' ? 'brand' :
                        order.status === 'in_progress' ? 'warning' :
                        order.status === 'canceled' ? 'error' :
                        order.status === 'ready' ? 'info' : 'success'
                      }
                    />
                  </td>
                  <td className="text-secondary small">
                    {new Date(order.created_at).toLocaleDateString()}
                  </td>
                  <td>
                    <div className="text-secondary">
                      {order.items?.map((item) => {
                        const product = products.find((p) => p.id === item.product_id);
                        return (
                          <div key={item.id} className="small">
                            {product ? product.name : t("unknownProduct")} x {item.quantity} {portionText(item.configuration)}
                          </div>
                        );
                      })}
                    </div>
                  </td>
                  <td>
                    <span className="fw-semibold">
                      {formatCurrency(totalsForOrder(order).revenue)}
                    </span>
                  </td>
                  <td className="text-secondary">
                    {formatCurrency(totalsForOrder(order).cost)}
                  </td>
                  <td className={(totalsForOrder(order).profit) >= 0 ? 'text-success' : 'text-error'}>
                    <span className="fw-semibold">
                      {formatCurrency(totalsForOrder(order).profit)}
                    </span>
                  </td>
                  <td>
                    <div className="order-actions">
                      <button
                        onClick={() => handleChangeStatus(order.id)}
                        className="btn btn-ghost btn-sm"
                        title={t("changeStatus")} aria-label={`${t("changeStatus")} #${order.id}`}
                      >
                        <FaSync size={14} />
                      </button>
                      <button
                        onClick={() => handleEditOrder(order)}
                        className="btn btn-ghost btn-sm"
                        title={t("edit")} aria-label={`${t("edit")} #${order.id}`} disabled={referencesUnavailable}
                      >
                        <FaPencilAlt size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteOrder(order.id)}
                        className="btn btn-ghost btn-sm text-error"
                        title={t("delete")} aria-label={`${t("delete")} #${order.id}`}
                      >
                        <FaTrash size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <div className="orders-mobile-list">
          {filteredOrders.map(order => {
            const totals = totalsForOrder(order);
            return <article key={order.id} className="order-mobile-card" aria-label={`${t('orderDetails')} #${order.id}`}>
              <div className="order-mobile-card-header">
                <span className="text-secondary">#{order.id}</span>
                <StatusBadge status={t(order.status)} variant={order.status === 'new' ? 'brand' : order.status === 'in_progress' ? 'warning' : order.status === 'canceled' ? 'error' : order.status === 'ready' ? 'info' : 'success'} />
              </div>
              <h2 className="h5">{renderOrderClient(order, true)}</h2>
              <div className="order-mobile-card-meta"><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleDateString(router.locale)}</time></div>
              <div className="order-mobile-card-total"><span>{t('total')}</span><strong>{formatCurrency(totals.revenue)}</strong></div>
              <details className="order-mobile-card-details"><summary>{t('orderDetails')}</summary>
                <ul>{order.items?.map((item, index) => <li key={item.id || index}>{products.find(product => product.id === item.product_id)?.name || t('unknownProduct')} × {item.quantity} {portionText(item.configuration)}</li>)}</ul>
                <dl><dt>{t('cost')}</dt><dd>{formatCurrency(totals.cost)}</dd><dt>{t('pc_estimated_profit')}</dt><dd>{formatCurrency(totals.profit)}</dd></dl>
                {order.comment && <p>{order.comment}</p>}
              </details>
              <div className="order-mobile-card-actions">
                <Button variant="primary" disabled={referencesUnavailable} onClick={() => handleEditOrder(order)} aria-label={`${t('edit')} #${order.id}`}><FaPencilAlt aria-hidden="true" /> {t('edit')}</Button>
                <Button variant="outline-secondary" onClick={() => handleChangeStatus(order.id)} aria-label={`${t('changeStatus')} #${order.id}`}><FaSync aria-hidden="true" /> {t('changeStatus')}</Button>
                <Button variant="outline-danger" onClick={() => handleDeleteOrder(order.id)} aria-label={`${t('delete')} #${order.id}`}><FaTrash aria-hidden="true" /> {t('delete')}</Button>
              </div>
            </article>;
          })}
        </div>
        </>
      )}

      {/* Modals */}
      <OrderModal
        orderId={editingOrder?.id}
        show={showOrderModal || showCreateOrderModal}
        onClose={handleCloseOrderModal}
        onSave={editingOrder ? handleSaveOrderChanges : handleCreateOrder}
        clientOptions={clientOptions}
        archivedClientId={editingOrder && orders.some(order => order.id === editingOrder.id &&
          order.client_id === editingOrder.client_id && order.client_archived === true) ? editingOrder.client_id : undefined}
        clientsFailed={Boolean(clientsError)}
        retryClients={() => Promise.allSettled([mutateClients(), mutateOrders()])}
        productOptions={productOptions}
        products={products}
        statusOptions={statusOptions}
        clientId={clientId}
        status={status}
        comment={comment}
        items={items}
        setClientId={setClientId}
        setStatus={setStatus}
        setComment={setComment}
        handleProductChange={handleProductChange}
        handleRefreshItemCost={handleRefreshItemCost}
        handleQuantityChange={handleQuantityChange}
        handleItemChange={handleItemChange}
        patchItem={(index, patch) => setItems(current => current.map((row,i) => i===index ? {...row,...patch} : row))}
        handleRemoveItem={handleRemoveItem}
        handleAddItem={handleAddItem}
      />

      <ClientModal
        show={showClientModal}
        onClose={handleCloseClientModal}
        client={selectedClient}
        getTelegramLink={(telegram) => `https://t.me/${telegram.replace('@', '')}`}
        getInstagramLink={(instagram) => `https://instagram.com/${instagram.replace('@', '')}`}
        getPhoneLink={(phone) => `tel:${phone}`}
        getMapLink={(address) => `https://maps.google.com/?q=${encodeURIComponent(address)}`}
      />

      <StatusModal
        show={showStatusModal}
        total={formatCurrency(orders.find(o=>o.id===statusOrderId)?.items?.reduce((sum,i)=>sum+i.price*i.quantity,0) ?? NaN)}
        onClose={() => setShowStatusModal(false)}
        onSave={handleSaveStatusChange}
        statusOptions={statusOptions}
        status={status}
        setStatus={setStatus}
      />

      <DeleteModal
        show={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onDelete={handleConfirmDelete}
      />
    </div>
  );
};

const WorkspaceOrders = () => {
  const { selectedWorkspaceId } = useWorkspace();
  return <Orders key={selectedWorkspaceId} />;
};

export default WorkspaceOrders;
