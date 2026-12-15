// Centralized API types for BatchVault
// All API response/request types should be defined here

// ===================== ORDER TYPES =====================

export interface LineConfiguration {
  version: 1;
  portions: { recipe_id: number; recipe_name?: string; grams: string; count: number }[];
  note?: string;
}

export interface OrderItem {
  reference_price?: number;
  configuration?: LineConfiguration;
  reset_configuration?: boolean;
  quote_token?: string;
  id?: number;
  cost_snapshot?: CostSnapshot | null;
  cost_source?: CostMode;
  product_id: number;
  quantity: number;
  price: number;
  cost_price: number;
}

export interface Order {
  id: number;
  client_id: number;
  date?: string;
  client_archived?: boolean;
  status: OrderStatus;
  comment?: string;
  created_at: string;
  updated_at?: string;
  items: OrderItem[];
  client?: Client; // Populated by backend
}

export type OrderStatus = 'new' | 'in_progress' | 'ready' | 'finished' | 'canceled';

export const ORDER_STATUSES: { value: OrderStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'ready', label: 'Ready' },
  { value: 'finished', label: 'Finished' },
  { value: 'canceled', label: 'Canceled' },
];

// ===================== CLIENT TYPES =====================

export interface Client {
  id: number;
  name: string;
  surname: string;
  telegram?: string;
  instagram?: string;
  phone?: string;
  address?: string;
  source: string;
  created_at?: string;
}

// ===================== PRODUCT TYPES =====================

export interface ProductPackage {
  id: number;
  name: string;
  weight?: number;
  net_weight_g?: number | null;
  unit_cost?: number | null;
}

export interface ProductOption {
  recipe_id: number;
  recipe?: Recipe;
}

export type ProductType = 'standard' | 'assortment';
export type CompositionBasis = 'products' | 'legacy_recipes';
export interface AssortmentComponent { component_product_id: number; quantity_g: number; position: number; }
export interface CompositionDetail {
  component_product_id?: number | null; product_name: string; recipe_id?: number | null; recipe_name?: string | null;
  quantity_g: number; position: number; status: string; cost_per_gram: number | null; content_cost: number | null; issues?: CostIssue[];
}
export interface CostProvenance {
  product_type: string; product_name: string; composition_basis?: string | null; components: CompositionDetail[];
  package?: ProductPackage | null;
}
export type CostMode = 'manual' | 'recipe' | 'assortment';
export interface CostIssue { code: string; message: string; recipe_id?: number; ingredient_id?: number; component_product_id?: number; }
export interface CostEstimate {
  composition_details?: CompositionDetail[];
  status: 'complete' | 'incomplete'; source: CostMode; total_cost: number | null;
  content_cost: number | null; packaging_cost: number | null; known_ingredient_cost: number;
  cost_per_gram: number | null; planned_yield_g?: number | null; net_weight_g?: number | null;
  components: { recipe_id: number; name: string; quantity_g: number; planned_yield_g: number | null; recipe_cost: number | null; cost_per_gram?: number | null; content_cost: number | null }[];
  issues: CostIssue[]; calculated_at: string;
}
export interface CostSnapshot { provenance?: CostProvenance | null; version: number; source: CostMode; amount: number; estimate?: CostEstimate; calculated_at: string; }
export interface ProductCostComponent { recipe_id: number; quantity_g: number; }

export interface Product {
  product_type?: string;
  composition_basis?: string | null;
  configuration_version?: number;
  recipe_id?: number | null;
  assortment_components?: AssortmentComponent[];
  refresh_required?: boolean;
  cost_mode?: CostMode;
  cost_recipe_id?: number | null;
  components?: ProductCostComponent[];
  cost_estimate?: CostEstimate;
  id: number;
  name: string;
  description?: string;
  price: number;
  cost: number;
  package_id: number;
  package?: ProductPackage;
  image?: string;
  image_url?: string;
  options: ProductOption[];
  created_at?: string;
}

// ===================== INGREDIENT TYPES =====================

export interface Ingredient {
  id: number;
  name: string;
  type: string;
  unit: string;
  quantity: number;
  cost_per_unit: number;
  supplier?: string;
  created_at?: string;
}

export interface Workspace {
  capabilities?: { product_types_v1?: boolean; cooking_v1?: boolean; production_profit_v1?: boolean };
  id: number;
  name: string;
  slug: string;
  account_id?: number;
  role: string;
  currency?: string;
}

export type UnitProfile = 'mass' | 'fine_mass' | 'volume' | 'count' | 'time';

export interface WorkspaceIngredient {
  id: number;
  created_at: string;
  updated_at: string;
  workspace_id: number;
  ingredient_id: number;
  active: boolean;
  alias?: string;
  category?: string;
  ingredient: Ingredient;
  latest_price?: Price;
  unit_profile?: UnitProfile;
  default_unit?: string;
  allowed_units?: string[];
}

// ===================== RECIPE TYPES =====================

export interface RecipeIngredient {
  id: number;
  recipe_id: number;
  ingredient_id: number;
  quantity: string;  // Go expects string, not number!
  unit: string;
  ingredient?: Ingredient;
  cost_status?: string;
  calculated_cost?: number;
  ingredientCost?: string;  // Calculated field from backend
}

export interface Recipe {
  planned_yield_g?: number | null;
  total_cost?: number;
  cost_estimate?: CostEstimate;
  id: number;
  name: string;
  description?: string;
  instructions?: string;
  servings: number;
  created_at?: string;
  ingredients?: RecipeIngredient[];
  recipe_ingredients?: RecipeIngredient[];
}

// ===================== PRICE TYPES =====================

export interface Price {
  id: number;
  ingredient_id: number;
  ingredient: Ingredient;
  price: number;
  unit: string;
  quantity: number;
  date: string;
  user_id?: number;
  workspace_id?: number;
  created_at?: string;
  updated_at?: string;
}

// ===================== DASHBOARD TYPES =====================

export interface DashboardStats {
  total_recipes: number;
  total_products: number;
  total_orders: number;
  pending_orders: number;
  recent_orders: RecentOrderSummary[];
  order_type_distribution: OrderTypeDistribution[];
}

export interface RecentOrderSummary {
  id: number;
  client_name: string;
  total_amount: number;
  status: string;
  order_date: string;
}

export interface OrderTypeDistribution {
  type: string;
  count: number;
}

export interface ProfitData {
  total_revenue: number;
  total_costs: number;
  total_profit: number;
  order_count: number;
}

// ===================== USER TYPES =====================

export interface User {
  id: number;
  username: string;
  email?: string;
  created_at?: string;
}

// ===================== API RESPONSE TYPES =====================

export interface ApiResponse<T> {
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  per_page: number;
}
