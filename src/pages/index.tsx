import { useSavedOrderRead } from '../hooks/useSavedOrderRead';
import { refreshOrderItemEstimate } from '../utils/orderHelpers';
import { effectiveProductCost, costIssues, invalidateCosting } from '../utils/costing';
import React, { useMemo, useState } from 'react';
import { Container, Row, Col, Card, Table, Button, ProgressBar } from 'react-bootstrap';
import useSWR from 'swr';
import useTranslation from 'next-translate/useTranslation';
import { useRouter } from 'next/router';
import fetcher from '../utils/fetcher';
import { useAuth, withAuth } from '../utils/authContext';
import LoadingState from '../components/LoadingState';
import { ProfitPanel } from '../components/ProductionProfit';
import OrderModal from '../components/modal/Orders/OrderModal';
import StatusModal from '../components/modal/Orders/StatusModal';
import DeleteModal from '../components/modal/Orders/DeleteModal';
import { MetricCard } from '../components/MetricCard';
import { DonutChart } from '../components/charts';
import StatusBadge from '../components/StatusBadge';
import { swrConfigs } from '../utils/swrConfig';
import {
  FaLeaf,
  FaBoxOpen,
  FaShoppingCart,
  FaChartPie,
  FaCalendarAlt,
  FaArrowUp,
  FaDollarSign,
  FaEye,
  FaCheckCircle,
  FaExclamationTriangle,
  FaUsers,
  FaChartLine,
  FaSync,
  FaPencilAlt,
  FaTrash
} from 'react-icons/fa';
import { Order, Client, Product, Ingredient, OrderItem, DashboardStats, ProfitData, ORDER_STATUSES, WorkspaceIngredient } from '../types/api';
import { calculateTotalPrice, createOrderItemFromProduct, updateOrderItem, removeOrderItem, addOrderItem } from '../utils/orderHelpers';
import { formatDate } from '../utils/contactHelpers';
import { useNotification } from '../hooks/useNotification';
import { useWorkspace } from '../utils/workspaceContext';
import { refreshOrderViews, workspaceFetcher, workspaceKey, WorkspaceSWRKey } from '../utils/workspaceSWR';

type DashboardStatusVariant = 'brand' | 'success' | 'warning' | 'error' | 'info';

const dashboardChartColors = [
  'var(--chart-accent-brand)',
  'var(--chart-accent-warn)',
  'var(--chart-accent-info)',
  'var(--chart-accent-good)',
  'var(--chart-accent-danger)',
] as const;

const getOrderStatusVariant = (status: string): DashboardStatusVariant => {
  switch (status) {
    case 'new':
      return 'brand';
    case 'in_progress':
      return 'warning';
    case 'finished':
    case 'completed':
      return 'success';
    case 'canceled':
      return 'error';
    default:
      return 'info';
  }
};

const fetchProfit = async (key: WorkspaceSWRKey): Promise<ProfitData> => {
  const data = await workspaceFetcher(key);
  if (!Number.isSafeInteger(data?.order_count) || data.order_count < 0 ||
      ![data.total_revenue, data.total_costs, data.total_profit].every(Number.isFinite)) {
    throw new Error('Invalid dashboard profit data');
  }
  return data;
};

const Dashboard = () => {
  const { t } = useTranslation('common');
  const router = useRouter();
  const { auth } = useAuth();
  const { selectedWorkspaceId, selectedCurrency, isWorkspaceReady } = useWorkspace();
  const { success, error: showError } = useNotification();
  const { readSavedOrder, savedOrderWarning } = useSavedOrderRead(selectedWorkspaceId);

  const key = (endpoint: string) => workspaceKey(endpoint, selectedWorkspaceId, auth.isAuthenticated && isWorkspaceReady);
  const dashboard = useSWR<DashboardStats>(key('/api/dashboard'), workspaceFetcher, swrConfigs.dashboard);
  const profit = useSWR<ProfitData>(key('/api/dashboard/profit'), fetchProfit, swrConfigs.dashboard);
  const orderList = useSWR<Order[]>(key('/api/orders'), workspaceFetcher, swrConfigs.list);
  const clientList = useSWR<Client[]>(key('/api/clients'), workspaceFetcher, swrConfigs.static);
  const ingredientList = useSWR<WorkspaceIngredient[]>(key('/api/workspace-ingredients'), workspaceFetcher, swrConfigs.static);
  const productList = useSWR<Product[]>(key('/api/products'), workspaceFetcher, swrConfigs.static);
  const dashboardStats = dashboard.data;
  const profitData = profit.data;
  const orders = orderList.data ?? [];
  const clients = clientList.data ?? [];
  const products = productList.data ?? [];
  const ingredients = useMemo(() => ingredientList.data?.map(row => row.ingredient) ?? [], [ingredientList.data]);
  const [pendingOnly, setPendingOnly] = useState(false);

  // State for order modal
  const [showOrderModal, setShowOrderModal] = React.useState(false);
  const [editingOrder, setEditingOrder] = React.useState<Order | null>(null);
  const [clientId, setClientId] = React.useState<number | null>(null);
  const [status, setStatus] = React.useState<string>("");
  const [comment, setComment] = React.useState<string>("");
  const [items, setItems] = React.useState<OrderItem[]>([]);

  // State for status and delete modals
  const [showStatusModal, setShowStatusModal] = React.useState<boolean>(false);
  const [showDeleteModal, setShowDeleteModal] = React.useState<boolean>(false);
  const [statusOrderId, setStatusOrderId] = React.useState<number | null>(null);
  const [deleteOrderId, setDeleteOrderId] = React.useState<number | null>(null);

  // Calculate real order statistics from actual orders data
  const orderStats = useMemo(() => {
    if (!orders.length) return { total: 0, new: 0, in_progress: 0, ready: 0, finished: 0, canceled: 0 };
    
    return orders.reduce((stats, order) => {
      stats.total++;
      switch (order.status) {
        case 'new':
          stats.new++;
          break;
        case 'in_progress':
          stats.in_progress++;
          break;
        case 'ready':
          stats.ready++;
          break;
        case 'finished':
          stats.finished++;
          break;
        case 'canceled':
          stats.canceled++;
          break;
      }
      return stats;
    }, { total: 0, new: 0, in_progress: 0, ready: 0, finished: 0, canceled: 0 });
  }, [orders]);

  // Get pending orders from real data
  const pendingOrders = useMemo(() => {
    if (!orders.length) return [];
    
    return orders
      .filter(order => order.status === 'new' || order.status === 'in_progress' || order.status === 'ready')
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5);
  }, [orders]);

  // Calculate completion rate from real data
  const completionRate = orderStats.total > 0 
    ? (orderStats.finished / orderStats.total) * 100 
    : 0;

  const statusOptions = useMemo(() => ORDER_STATUSES.map(status => ({
    value: status.value,
    label: t(status.value),
  })), [t]);

  const ingredientTypesData = useMemo(() => {
    if (!ingredients.length) return null;

    const typeCount: { [key: string]: number } = {};
    ingredients.forEach((ingredient: Ingredient) => {
      const type = ingredient.type || 'Unknown';
      typeCount[type] = (typeCount[type] || 0) + 1;
    });

    const types = Object.keys(typeCount);
    const counts = Object.values(typeCount);
    
    return {
      labels: types,
      datasets: [
        {
          data: counts,
          backgroundColor: ['#3f51b5', '#ff4081', '#4caf50', '#ff9800', '#673ab7', '#e91e63', '#9c27b0', '#607d8b'],
          hoverBackgroundColor: ['#303f9f', '#f50057', '#388e3c', '#f57c00', '#512da8', '#c2185b', '#7b1fa2', '#455a64'],
          borderWidth: 0,
        },
      ],
    };
  }, [ingredients]);

  const visibleOrders = pendingOnly ? pendingOrders : dashboardStats?.recent_orders ?? [];
  const tableSource = pendingOnly ? orderList : dashboard;

  const refresh = () => {
    void refreshOrderViews(selectedWorkspaceId);
    void Promise.allSettled([clientList.mutate(), ingredientList.mutate(), productList.mutate()]);
  };

  const readNotice = (source: { error?: unknown; data?: unknown; mutate: () => Promise<unknown> }, label: string) => {
    if (!source.error) return null;
    return (
      <div className="alert alert-warning d-flex align-items-center gap-2 flex-wrap" role="alert">
        <span>{label} · {t(source.data != null ? 'dashboardStale' : 'costingUnavailable')}</span>
        <Button variant="outline-secondary" size="sm" onClick={() => void source.mutate()}>{t('tryAgain')}</Button>
      </div>
    );
  };
  const awaiting = (error: unknown) => error ? '—' : t('loading');
  const money = (value: number) => Number.isFinite(value)
    ? `${value.toFixed(2)} ${selectedCurrency ?? ''}`.trim()
    : '—';

  // Handle order editing (copied from orders.tsx)
  const handleEditOrder = (order: Order) => {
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
  };

  const handleCloseOrderModal = () => {
    setEditingOrder(null);
    setClientId(null);
    setStatus("");
    setComment("");
    setItems([]);
    setShowOrderModal(false);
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
        success(editingOrder ? t('orderUpdated') : t('orderCreated'));
      }
      handleCloseOrderModal();
    } catch (error) {
      if (activeCostWorkspace.current !== context) return;
      await invalidateCosting(workspace);
      if (activeCostWorkspace.current !== context) return;
      if ((error as { status?: number })?.status === 400) void Promise.allSettled([clientList.mutate(), orderList.mutate()]);
      throw error;
    }
  };

  // Handle product changes in order modal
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
      updatedItems[index] = { ...createOrderItemFromProduct(product), reference_price: product.price, id: items[index].id, cost_source: product.cost_mode || 'manual' };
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
    setItems(updateOrderItem(items, index, 'quantity', quantity));
  };

  const handleItemChange = (index: number, field: keyof OrderItem, value: string | number) => {
    setItems(updateOrderItem(items, index, field, value));
  };

  const handleRemoveItem = (index: number) => {
    setItems(removeOrderItem(items, index));
  };

  const handleAddItem = () => {
    setItems(addOrderItem(items));
  };

  // Handle status change (copied from orders.tsx)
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

  // Handle delete order (copied from orders.tsx)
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

  const clientOptions = clients.map((client) => ({
    value: client.id,
    label: `${client.name} ${client.surname}`,
  }));

  const productOptions = products.map((product) => ({
    value: product.id,
    label: product.name,
  }));

  if (!auth.isAuthenticated) {
    return (
      <Container className="text-center py-5">
        <h2>{t('pleaseSignIn')}</h2>
        <Button 
          variant="primary" 
          className="mt-3" 
          onClick={() => router.push('/auth/signin')}
        >
          {t('signIn')}
        </Button>
      </Container>
    );
  }

  return (
    <div className="page-container dashboard-page">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title d-flex align-items-center gap-3">
            <FaChartPie className="text-primary" />
            {t('dashboard')}
          </h1>
          <p className="page-subtitle">
            {t('dashboardDescription')}
          </p>
        </div>
        <Button variant="outline-primary" size="sm" onClick={refresh}>
          <FaSync className="me-2" />
          {t('refresh')}
        </Button>
      </div>

      <div className="page-content">
        {savedOrderWarning}
        {readNotice(dashboard, t('dashboard'))}
        {readNotice(ingredientList, t('ingredients'))}
        {readNotice(clientList, t('clients'))}
        {readNotice(productList, t('products'))}
        <Row className="dashboard-stat-grid g-3 mb-4">
          <Col xs={12} md={6} xxl={3}>
            <MetricCard
              title={t('totalOrders')}
              value={dashboardStats?.total_orders ?? awaiting(dashboard.error)}
              icon={<FaShoppingCart size={20} />}
              iconVariant="primary"
            />
          </Col>

          <Col xs={12} md={6} xxl={3}>
            <MetricCard
              title={t('totalIngredients')}
              value={ingredientList.data?.length ?? awaiting(ingredientList.error)}
              icon={<FaLeaf size={20} />}
              iconVariant="success"
            />
          </Col>

          <Col xs={12} md={6} xxl={3}>
            <MetricCard
              title={t('totalClients')}
              value={clientList.data?.length ?? awaiting(clientList.error)}
              icon={<FaUsers size={20} />}
              iconVariant="warning"
            />
          </Col>

          <Col xs={12} md={6} xxl={3}>
            <MetricCard
              title={t('totalProducts')}
              value={dashboardStats?.total_products ?? awaiting(dashboard.error)}
              icon={<FaBoxOpen size={20} />}
              iconVariant="info"
            />
          </Col>
        </Row>

        <ProfitPanel />
        {/* Profit Analytics Section */}
        <div className="section-header mb-3">
          <h4 className="section-title d-flex align-items-center gap-2">
            <FaChartLine className="text-primary" />
            {t('profitAnalytics')}
          </h4>
        </div>

        {readNotice(profit, t('profitAnalytics'))}
        {!profitData && !profit.error && <LoadingState />}
        {profitData && (
          <Row className="dashboard-stat-grid g-3 mb-4">
            <Col xs={12} md={6} xxl={3}>
              <MetricCard
                title={t('totalRevenue')}
                value={money(profitData.total_revenue)}
                icon={<FaArrowUp size={20} />}
                iconVariant="success"
              />
            </Col>

            <Col xs={12} md={6} xxl={3}>
              <MetricCard
                title={t('totalCosts')}
                value={money(profitData.total_costs)}
                icon={<FaDollarSign size={20} />}
                iconVariant="warning"
              />
            </Col>

            <Col xs={12} md={6} xxl={3}>
              <MetricCard
                title={t('pc_estimated_profit')}
                value={money(profitData.total_profit)}
                icon={<FaChartLine size={20} />}
                iconVariant="success"
              />
            </Col>

            <Col xs={12} md={6} xxl={3}>
              <MetricCard
                title={`${t('pc_estimated_profit')} / ${t('order').toLowerCase()}`}
                value={profitData.order_count > 0 ? money(profitData.total_profit / profitData.order_count) : '—'}
                icon={<FaCheckCircle size={20} />}
                iconVariant="info"
              />
            </Col>
          </Row>
        )}

        {readNotice(orderList, t('orders'))}
        <Row className="dashboard-performance-grid g-3 mb-4">
          <Col xs={12} md={6} xxl={3}>
            <Card className="border-0 h-100 shadow-sm">
              <Card.Body className="p-3">
                <Card.Title className="mb-3 fs-6 d-flex align-items-center">
                  <FaCheckCircle className="me-2 text-success" />
                  {t('orderCompletion')}
                </Card.Title>
                {!orderList.data ? awaiting(orderList.error) : !orderStats.total ? t('noOrdersFound') : (
                  <>
                    <div className="mb-2">
                      <div className="d-flex justify-content-between mb-1">
                        <small className="text-muted">{t('completed')}</small>
                        <small className="fw-bold">{completionRate.toFixed(1)}%</small>
                      </div>
                      <ProgressBar
                        now={completionRate}
                        variant="success"
                        style={{ height: '8px' }}
                      />
                    </div>
                    <div className="small text-muted">
                      {orderStats.finished} {t('of')} {orderStats.total} {t('orders')}
                    </div>
                  </>
                )}
              </Card.Body>
            </Card>
          </Col>
          
          <Col xs={12} md={6} xxl={3}>
            <Card className="border-0 h-100 shadow-sm rounded-lg">
              <Card.Body className="p-3">
                <Card.Title className="mb-3 fs-6 d-flex align-items-center">
                  <FaChartLine className="me-2 text-primary" />
                  {t('orderStatus')}
                </Card.Title>
                {!orderList.data ? awaiting(orderList.error) : orderStats.total > 0 ? (
                  <DonutChart
                    data={[
                      { label: t('new'), value: orderStats.new, color: 'var(--chart-accent-brand)' },
                      { label: t('inProgress'), value: orderStats.in_progress, color: 'var(--chart-accent-warn)' },
                      { label: t('ready'), value: orderStats.ready, color: 'var(--chart-accent-info)' },
                      { label: t('finished'), value: orderStats.finished, color: 'var(--chart-accent-good)' },
                      { label: t('canceled'), value: orderStats.canceled, color: 'var(--chart-accent-danger)' }
                    ].filter(d => d.value > 0)}
                    size={200}
                    innerRadius={60}
                    showLegend={false}
                    centerText={orderStats.total.toString()}
                    centerSubtext={t('orders')}
                  />
                ) : (
                  <div className="text-center py-4">
                    <small className="text-muted">{t('noOrdersFound')}</small>
                  </div>
                )}
              </Card.Body>
            </Card>
          </Col>

          <Col xs={12} md={6} xxl={3}>
            <Card className="border-0 h-100 shadow-sm rounded-lg">
              <Card.Body className="p-3">
                <Card.Title className="mb-3 fs-6 d-flex align-items-center">
                  <FaLeaf className="me-2 text-success" />
                  {t('ingredientTypes')}
                </Card.Title>
                {!ingredientList.data ? awaiting(ingredientList.error) : ingredientTypesData ? (
                  <DonutChart
                    data={ingredientTypesData.labels.map((label, i) => ({
                      label,
                      value: ingredientTypesData.datasets[0].data[i],
                      color: dashboardChartColors[i % dashboardChartColors.length]
                    }))}
                    size={200}
                    innerRadius={60}
                    showLegend={false}
                    centerText={ingredients.length.toString()}
                    centerSubtext={t('ingredients')}
                  />
                ) : (
                  <div className="text-center py-4">
                    <small className="text-muted">{t('noIngredientsFound')}</small>
                  </div>
                )}
              </Card.Body>
            </Card>
          </Col>

          <Col xs={12} md={6} xxl={3}>
            <Card className="border-0 h-100 shadow-sm rounded-lg">
              <Card.Body className="p-3">
                <Card.Title className="mb-3 fs-6 d-flex align-items-center">
                  <FaDollarSign className="me-2 text-warning" />
                  {t('revenueVsCosts')}
                </Card.Title>
                {!profitData ? awaiting(profit.error) : profitData.total_revenue > 0 || profitData.total_costs > 0 ? (
                  <DonutChart
                    data={[
                      { label: t('totalRevenue'), value: profitData.total_revenue, color: 'var(--chart-accent-good)' },
                      { label: t('totalCosts'), value: profitData.total_costs, color: 'var(--chart-accent-warn)' },
                    ]}
                    size={200}
                    innerRadius={60}
                    showLegend={false}
                    centerText={profitData.total_revenue > 0 ? `${((profitData.total_profit / profitData.total_revenue) * 100).toFixed(0)}%` : '—'}
                    centerSubtext={t('margin')}
                    currency={selectedCurrency || ''}
                  />
                ) : (
                  <div className="text-center py-4">
                    <small className="text-muted">{profitData.order_count ? money(0) : t('noOrdersFound')}</small>
                  </div>
                )}
              </Card.Body>
            </Card>
          </Col>
        </Row>

        {/* Recent Orders Table */}
        <Row>
          <Col>
            <Card className="border-0 shadow-sm">
              <Card.Body className="p-3">
                <div className="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                  <Card.Title className="mb-0 fs-5 d-flex align-items-center">
                    <FaCalendarAlt className="me-2 text-primary" />
                    {t(pendingOnly ? 'pendingOrders' : 'recentOrders')}
                  </Card.Title>
                  <Button variant={pendingOnly ? 'primary' : 'outline-secondary'} size="sm"
                    aria-pressed={pendingOnly} onClick={() => setPendingOnly(value => !value)}>
                    {t('pendingOrders')} {dashboardStats?.pending_orders}
                  </Button>
                  <Button 
                    variant="outline-primary" 
                    size="sm"
                    onClick={() => router.push('/orders')}
                  >
                    <FaEye className="me-1" />
                    {t('viewAll')}
                  </Button>
                </div>
                
                {!tableSource.data ? awaiting(tableSource.error) : visibleOrders.length > 0 ? (
                  <div className="table-responsive">
                    <Table hover size="sm" className="mb-0">
                      <thead className="table-light">
                        <tr>
                          <th className="border-0">{t('order')}</th>
                          <th className="border-0">{t('client')}</th>
                          <th className="border-0">{t('status')}</th>
                          <th className="border-0">{t('amount')}</th>
                          <th className="border-0">{t('date')}</th>
                          <th className="border-0 text-center">{t('actions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleOrders.map((order) => {
                          const isApiOrder = 'client_name' in order;
                          const statusVariant = getOrderStatusVariant(order.status);
                          
                          return (
                            <tr key={order.id}>
                              <td className="fw-bold">#{order.id}</td>
                              <td>
                                {orders.find(row => row.id === order.id)?.client_archived
                                  ? t('archivedClient')
                                  : isApiOrder
                                  ? order.client_name || t('unknownClient')
                                  : (() => {
                                      const client = clients.find(c => c.id === order.client_id);
                                      return client ? `${client.name} ${client.surname || ''}`.trim() : t('unknownClient');
                                    })()
                                }
                              </td>
                              <td>
                                <StatusBadge status={t(order.status)} variant={statusVariant} />
                              </td>
                              <td className="fw-bold text-success">
                                {money(isApiOrder ? order.total_amount : calculateTotalPrice(order.items ?? []))}
                              </td>
                              <td className="text-muted">
                                {formatDate(isApiOrder ? order.order_date : order.created_at)}
                              </td>
                              <td className="text-center">
                                <div className="d-flex gap-1 align-items-center justify-content-center">
                                  <button 
                                    disabled={!orders.some(row => row.id === order.id)}
                                    onClick={() => handleChangeStatus(order.id)}
                                    className="action-icon-btn"
                                    title={t("changeStatus")}
                                  >
                                    <FaSync size={12} />
                                  </button>
                                  <button 
                                    disabled={!clientList.data || !productList.data || !orders.some(row => row.id === order.id)}
                                    onClick={() => {
                                      const fullOrder = orders.find(o => o.id === order.id);
                                      if (fullOrder) handleEditOrder(fullOrder);
                                    }}
                                    className="action-icon-btn"
                                    title={t("edit")}
                                  >
                                    <FaPencilAlt size={12} />
                                  </button>
                                  <button 
                                    onClick={() => handleDeleteOrder(order.id)}
                                    className="action-icon-btn text-danger"
                                    title={t("delete")}
                                  >
                                    <FaTrash size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </Table>
                  </div>
                ) : (
                  <div className="text-center py-4">
                    <FaExclamationTriangle className="text-muted mb-2" size={24} />
                    <p className="text-muted mb-0">{t(pendingOnly ? 'noPendingOrders' : 'noOrdersFound')}</p>
                  </div>
                )}
              </Card.Body>
            </Card>
          </Col>
        </Row>
      </div>

      {/* Order Modal */}
      <OrderModal
        orderId={editingOrder?.id}
        show={showOrderModal}
        onClose={handleCloseOrderModal}
        onSave={handleSaveOrderChanges}
        clientOptions={clientOptions}
        archivedClientId={editingOrder && orders.some(order => order.id === editingOrder.id &&
          order.client_id === editingOrder.client_id && order.client_archived === true) ? editingOrder.client_id : undefined}
        clientsFailed={Boolean(clientList.error)}
        retryClients={() => Promise.allSettled([clientList.mutate(), orderList.mutate()])}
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

      {/* Status Modal */}
      <StatusModal
        show={showStatusModal}
        total={money(orders.find(o=>o.id===statusOrderId)?.items?.reduce((sum,i)=>sum+i.price*i.quantity,0) ?? NaN)}
        onClose={() => setShowStatusModal(false)}
        onSave={handleSaveStatusChange}
        statusOptions={statusOptions}
        status={status}
        setStatus={setStatus}
      />

      {/* Delete Modal */}
      <DeleteModal
        show={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onDelete={handleConfirmDelete}
      />
    </div>
  );
};

const WorkspaceDashboard = () => {
  const { selectedWorkspaceId } = useWorkspace();
  return <Dashboard key={selectedWorkspaceId} />;
};

export default withAuth(WorkspaceDashboard);
