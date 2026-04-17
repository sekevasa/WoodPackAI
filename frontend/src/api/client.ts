import axios from 'axios';

const BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:8000/api';

const client = axios.create({ baseURL: BASE_URL });

client.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export default client;

// ── Auth ───────────────────────────────────────────────────────────────────
export const authApi = {
  getLoginUrl: () => client.get('/auth/login').then((r) => r.data.auth_url),
  getMe: () => client.get('/auth/me').then((r) => r.data),
  devToken: () => client.post('/auth/dev-token').then((r) => r.data),
};

// ── Agents ─────────────────────────────────────────────────────────────────
export const agentsApi = {
  getThreads: (params?: { status?: string; thread_type?: string }) =>
    client.get('/agents/threads', { params }).then((r) => r.data),
  getThread: (id: string) => client.get(`/agents/threads/${id}`).then((r) => r.data),
  triggerInquiry: (data: any) => client.post('/agents/sales/inquiry', data).then((r) => r.data),
  getEmails: (agent: string, unread_only = false) =>
    client.get(`/agents/emails/${agent}`, { params: { unread_only } }).then((r) => r.data),
  labelEmail: (message_id: string, agent: string) =>
    client.post('/agents/emails/label', { message_id, agent }).then((r) => r.data),
  getApprovals: (status = 'PENDING') =>
    client.get('/agents/approvals', { params: { status } }).then((r) => r.data),
  actionApproval: (id: string, data: any) =>
    client.post(`/agents/approvals/${id}/action`, data).then((r) => r.data),
  getDrafts: (agent?: string) =>
    client.get('/agents/drafts', { params: { agent } }).then((r) => r.data),
  pushDraftToGmail: (id: string) =>
    client.post(`/agents/drafts/${id}/send-to-gmail`).then((r) => r.data),
};

// ── Masters ────────────────────────────────────────────────────────────────
export const mastersApi = {
  getCustomers: () => client.get('/masters/customers').then((r) => r.data),
  createCustomer: (d: any) => client.post('/masters/customers', d).then((r) => r.data),
  updateCustomer: (id: string, d: any) => client.put(`/masters/customers/${id}`, d).then((r) => r.data),
  deleteCustomer: (id: string) => client.delete(`/masters/customers/${id}`).then((r) => r.data),
  toggleCustomerActive: (id: string) => client.patch(`/masters/customers/${id}/toggle-active`).then((r) => r.data),

  getSuppliers: () => client.get('/masters/suppliers').then((r) => r.data),
  createSupplier: (d: any) => client.post('/masters/suppliers', d).then((r) => r.data),
  updateSupplier: (id: string, d: any) => client.put(`/masters/suppliers/${id}`, d).then((r) => r.data),
  deleteSupplier: (id: string) => client.delete(`/masters/suppliers/${id}`).then((r) => r.data),
  toggleSupplierActive: (id: string) => client.patch(`/masters/suppliers/${id}/toggle-active`).then((r) => r.data),

  getMaterials: () => client.get('/masters/materials').then((r) => r.data),
  getBomEligibleMaterials: () => client.get('/masters/materials/bom-eligible').then((r) => r.data),
  createMaterial: (d: any) => client.post('/masters/materials', d).then((r) => r.data),
  updateMaterial: (id: string, d: any) => client.put(`/masters/materials/${id}`, d).then((r) => r.data),
  deleteMaterial: (id: string) => client.delete(`/masters/materials/${id}`).then((r) => r.data),
  toggleMaterialActive: (id: string) => client.patch(`/masters/materials/${id}/toggle-active`).then((r) => r.data),
  ensureTimberMaterial: (d: { species_id: string; length_mm: number; width_mm: number; thickness_mm: number; heat_treated?: boolean }) =>
    client.post('/masters/materials/ensure-timber', d).then((r) => r.data),

  getMachines: () => client.get('/masters/machines').then((r) => r.data),
  createMachine: (d: any) => client.post('/masters/machines', d).then((r) => r.data),
  updateMachine: (id: string, d: any) => client.put(`/masters/machines/${id}`, d).then((r) => r.data),
  deleteMachine: (id: string) => client.delete(`/masters/machines/${id}`).then((r) => r.data),
  toggleMachineActive: (id: string) => client.patch(`/masters/machines/${id}/toggle-active`).then((r) => r.data),

  getWorkerRoles: () => client.get('/masters/worker-roles').then((r) => r.data),
  createWorkerRole: (d: any) => client.post('/masters/worker-roles', d).then((r) => r.data),
  updateWorkerRole: (id: string, d: any) => client.put(`/masters/worker-roles/${id}`, d).then((r) => r.data),
  deleteWorkerRole: (id: string) => client.delete(`/masters/worker-roles/${id}`).then((r) => r.data),
  toggleWorkerRoleActive: (id: string) => client.patch(`/masters/worker-roles/${id}/toggle-active`).then((r) => r.data),

  getProducts: () => client.get('/masters/products').then((r) => r.data),
  createProduct: (d: any) => client.post('/masters/products', d).then((r) => r.data),
  updateProduct: (id: string, d: any) => client.put(`/masters/products/${id}`, d).then((r) => r.data),
  deleteProduct: (id: string) => client.delete(`/masters/products/${id}`).then((r) => r.data),
  toggleProductActive: (id: string) => client.patch(`/masters/products/${id}/toggle-active`).then((r) => r.data),

  getBoms: () => client.get('/masters/boms').then((r) => r.data),
  getBom: (id: string) => client.get(`/masters/boms/${id}`).then((r) => r.data),
  createBom: (d: any) => client.post('/masters/boms', d).then((r) => r.data),
  updateBom: (id: string, d: any) => client.put(`/masters/boms/${id}`, d).then((r) => r.data),
  deleteBom: (id: string) => client.delete(`/masters/boms/${id}`).then((r) => r.data),
  getProductBom: (productId: string) => client.get(`/masters/products/${productId}/bom`).then((r) => r.data),
  getProductBaseCost: (productId: string) => client.get(`/masters/products/${productId}/base-cost`).then((r) => r.data),
};

// ── Orders ─────────────────────────────────────────────────────────────────
export const ordersApi = {
  getSalesOrders: (status?: string) =>
    client.get('/orders/sales', { params: { status } }).then((r) => r.data),
  getSalesOrder: (id: string) => client.get(`/orders/sales/${id}`).then((r) => r.data),
  createSalesOrder: (data: {
    customer_id: string;
    order_number?: string;
    status?: string;
    priority?: number;
    requested_delivery_date?: string;
    committed_delivery_date?: string;
    notes?: string;
    items: { product_id: string; quantity: number; bom_id?: string; unit_price?: number }[];
  }) => client.post('/orders/sales', data).then((r) => r.data),
  updateOrderPriority: (id: string, priority: number) =>
    client.patch(`/orders/sales/${id}/priority`, null, { params: { priority } }).then((r) => r.data),
  updateOrderStatus: (id: string, status: string) =>
    client.patch(`/orders/sales/${id}/status`, null, { params: { status } }).then((r) => r.data),
  getProductionJobs: (status?: string) =>
    client.get('/orders/production', { params: { status } }).then((r) => r.data),
  getPurchaseOrders: (status?: string) =>
    client.get('/orders/purchase', { params: { status } }).then((r) => r.data),
};

// ── Inventory ──────────────────────────────────────────────────────────────
export const inventoryApi = {
  getInventory: () => client.get('/inventory/').then((r) => r.data),
  getSeasoningBatches: () => client.get('/inventory/seasoning').then((r) => r.data),
  adjustInventory: (data: {
    wood_code?: string;
    length_mm?: number;
    width_mm?: number;
    thickness_mm?: number;
    ht_nt?: string;
    material_id?: string;
    quantity_to_add: number;
    unit?: string;
    location?: string;
  }) => client.post('/inventory/adjust', data).then((r) => r.data),
};

// ── Imports ────────────────────────────────────────────────────────────────
export const importsApi = {
  importExcel: (type: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return client.post(`/imports/excel/${type}`, form).then((r) => r.data);
  },
  downloadTemplate: (type: string) =>
    client.get(`/imports/template/${type}`, { responseType: 'blob' }).then((r) => {
      const url = window.URL.createObjectURL(new Blob([r.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${type}_template.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
    }),
  tallySync: () => client.post('/imports/tally/sync').then((r) => r.data),
  tallyPreview: () => client.get('/imports/tally/preview').then((r) => r.data),
};

// ── Production Planning ────────────────────────────────────────────────────
export const productionApi = {
  getPlan: (start_date?: string) =>
    client.get('/production-planning/plan', { params: { start_date } }).then((r) => r.data),
  getFullPlan: (sales_order_id: string, start_date?: string) =>
    client.post('/production-planning/full-plan', { sales_order_id, start_date }).then((r) => r.data),
  getBomClassification: () =>
    client.get('/production-planning/inventory-bom-classification').then((r) => r.data),
};
export const pipelineApi = {
  getOrders: (include_statuses?: string) =>
    client.get('/pipeline/orders', { params: { include_statuses } }).then((r) => r.data),
  getInventoryRunway: () =>
    client.get('/pipeline/inventory-runway').then((r) => r.data),
  getInventoryDays: (lookback_days = 30) =>
    client.get('/pipeline/inventory-days', { params: { lookback_days } }).then((r) => r.data),
  getSummary: () =>
    client.get('/pipeline/summary').then((r) => r.data),
};

// ── Analytics ──────────────────────────────────────────────────────────────
export const analyticsApi = {
  getInventoryForecast: (lookback_weeks = 26, horizon_weeks = 12) =>
    client.get('/analytics/inventory-forecast', { params: { lookback_weeks, horizon_weeks } }).then((r) => r.data),
  getCapacityCalibration: (lookback_days = 180) =>
    client.get('/analytics/capacity-calibration', { params: { lookback_days } }).then((r) => r.data),
  applyCalibration: (approvals: { bom_operation_id: string; approved_time_per_unit: number }[]) =>
    client.post('/analytics/capacity-calibration/apply', { approvals }).then((r) => r.data),
};

// ── Metrics ────────────────────────────────────────────────────────────────
export const metricsApi = {
  getSales: (months = 6) =>
    client.get('/metrics/sales', { params: { months } }).then((r) => r.data),
  getProduction: (months = 6) =>
    client.get('/metrics/production', { params: { months } }).then((r) => r.data),
  getWastage: (months = 6, material_id?: string) =>
    client.get('/metrics/wastage', { params: { months, material_id } }).then((r) => r.data),
  logWastage: (data: { material_id: string; wastage_type: string; quantity_cft: number; log_date?: string; production_job_id?: string; notes?: string }) =>
    client.post('/metrics/wastage', data).then((r) => r.data),
  getReconciliation: (months = 6) =>
    client.get('/metrics/reconciliation', { params: { months } }).then((r) => r.data),
};

// ── Procurement ────────────────────────────────────────────────────────────
export const procurementApi = {
  getShortfalls: () =>
    client.get('/procurement/shortfalls').then((r) => r.data),
  run: () =>
    client.post('/procurement/run').then((r) => r.data),
  createPO: (data: {
    supplier_id: string;
    items: { material_id: string; quantity: number; unit: string; unit_price: number; specs?: any }[];
    expected_delivery_date?: string;
    notes?: string;
    sales_order_id?: string;
  }) => client.post('/procurement/po', data).then((r) => r.data),
  listPOs: (status?: string) =>
    client.get('/procurement/pos', { params: { status } }).then((r) => r.data),
  updatePOStatus: (poId: string, status: string) =>
    client.patch(`/procurement/po/${poId}/status`, null, { params: { status } }).then((r) => r.data),
};

// ── Customer Portal (internal token generation) ────────────────────────────
export const portalApi = {
  generateToken: (orderNumber: string) =>
    client.post(`/portal/order/${orderNumber}/token`).then((r) => r.data),
};

// ── Species ────────────────────────────────────────────────────────────────
export const speciesApi = {
  getSpecies: () => client.get('/masters/species').then((r) => r.data),
  createSpecies: (d: any) => client.post('/masters/species', d).then((r) => r.data),
  updateSpecies: (id: string, d: any) => client.put(`/masters/species/${id}`, d).then((r) => r.data),
  deleteSpecies: (id: string) => client.delete(`/masters/species/${id}`).then((r) => r.data),
  toggleSpeciesActive: (id: string) => client.patch(`/masters/species/${id}/toggle-active`).then((r) => r.data),
};

// ── Pricing ────────────────────────────────────────────────────────────────
export const pricingApi = {
  getMappings: (params?: { customer_id?: string; product_id?: string }) =>
    client.get('/pricing/mappings', { params }).then((r) => r.data),
  createMapping: (d: any) => client.post('/pricing/mappings', d).then((r) => r.data),
  deactivateMapping: (id: string) => client.delete(`/pricing/mappings/${id}`).then((r) => r.data),
  toggleMappingActive: (id: string) => client.patch(`/pricing/mappings/${id}/toggle-active`).then((r) => r.data),
  getConfig: (id: string) => client.get(`/pricing/mappings/${id}/config`).then((r) => r.data),
  saveConfig: (id: string, d: any) => client.put(`/pricing/mappings/${id}/config`, d).then((r) => r.data),
  calculate: (id: string) => client.post(`/pricing/mappings/${id}/calculate`).then((r) => r.data),
  getMasterBom: (id: string) => client.get(`/pricing/mappings/${id}/master-bom`).then((r) => r.data),
  getDeliveryBom: (id: string) => client.get(`/pricing/mappings/${id}/delivery-bom`).then((r) => r.data),
  copyBomToDelivery: (id: string) => client.post(`/pricing/mappings/${id}/delivery-bom/copy`).then((r) => r.data),
  updateDeliveryBom: (id: string, d: any) => client.put(`/pricing/mappings/${id}/delivery-bom`, d).then((r) => r.data),
};

// ── Inventory Orders ───────────────────────────────────────────────────────
export const inventoryOrdersApi = {
  getOrders: (status?: string) =>
    client.get('/inventory-orders', { params: { status } }).then((r) => r.data),
  getOrder: (id: string) => client.get(`/inventory-orders/${id}`).then((r) => r.data),
  getOrderDetail: (id: string) => client.get(`/inventory-orders/${id}/detail`).then((r) => r.data),
  createOrder: (d: any) => client.post('/inventory-orders', d).then((r) => r.data),
  updateStatus: (id: string, status: string) =>
    client.patch(`/inventory-orders/${id}/status`, null, { params: { status } }).then((r) => r.data),
  deleteOrder: (id: string) => client.delete(`/inventory-orders/${id}`).then((r) => r.data),
  saveDraft: (id: string, d: {
    items: { item_id: string; received_quantity: number }[];
    additional_items?: { wood_code: string; length_mm: number; width_mm: number; thickness_mm: number; ht_nt: string; quantity: number; notes?: string }[];
  }) => client.post(`/inventory-orders/${id}/save-draft`, d).then((r) => r.data),
  reconcile: (id: string, d: {
    items: { item_id: string; received_quantity: number }[];
    additional_items?: { wood_code: string; length_mm: number; width_mm: number; thickness_mm: number; ht_nt: string; quantity: number; notes?: string }[];
  }) => client.post(`/inventory-orders/${id}/reconcile`, d).then((r) => r.data),
  getSuspense: (params?: { status?: string; wood_code?: string }) =>
    client.get('/inventory-orders/suspense/list', { params }).then((r) => r.data),
  recordSuspenseAction: (id: string, d: {
    action_type: string;
    action_date: string;
    description: string;
    actioned_by: string;
    received_quantity?: number;
  }) =>
    client.post(`/inventory-orders/suspense/${id}/action`, d).then((r) => r.data),
};

// ── Agent Knowledge ────────────────────────────────────────────────────────
export const knowledgeApi = {
  list: (params?: { agent?: string; category?: string }) =>
    client.get('/agents/knowledge', { params }).then((r) => r.data),
  create: (d: { agent: string; category: string; key: string; value: string }) =>
    client.post('/agents/knowledge', d).then((r) => r.data),
  update: (id: string, d: { agent: string; category: string; key: string; value: string }) =>
    client.put(`/agents/knowledge/${id}`, d).then((r) => r.data),
  toggle: (id: string) =>
    client.patch(`/agents/knowledge/${id}/toggle`).then((r) => r.data),
  delete: (id: string) =>
    client.delete(`/agents/knowledge/${id}`).then((r) => r.data),
  stats: () =>
    client.get('/agents/knowledge/stats').then((r) => r.data),
  chat: (agent: string, message: string) =>
    client.post('/agents/knowledge/chat', { agent, message }).then((r) => r.data),
};

// ── CRM ────────────────────────────────────────────────────────────────────
export const crmApi = {
  // Leads / Customers
  listLeads: (params?: { entity_type?: string; lead_status?: string }) =>
    client.get('/crm/leads', { params }).then((r) => r.data),
  createLead: (d: any) => client.post('/crm/leads', d).then((r) => r.data),
  updateLead: (id: string, d: any) => client.put(`/crm/leads/${id}`, d).then((r) => r.data),
  convertLead: (id: string) => client.post(`/crm/leads/${id}/convert`).then((r) => r.data),
  toggleLeadActive: (id: string) => client.patch(`/crm/leads/${id}/toggle-active`).then((r) => r.data),
  bulkImportLeads: (file: File) => {
    const form = new FormData(); form.append('file', file);
    return client.post('/crm/leads/bulk-import', form).then((r) => r.data);
  },

  // Contact roles
  listContactRoles: () => client.get('/crm/contact-roles').then((r) => r.data),
  createContactRole: (name: string) => client.post('/crm/contact-roles', { name }).then((r) => r.data),

  // Contacts
  listContacts: (entity_type: string, entity_id: string) =>
    client.get('/crm/contacts', { params: { entity_type, entity_id } }).then((r) => r.data),
  createContact: (d: any) => client.post('/crm/contacts', d).then((r) => r.data),
  updateContact: (id: string, d: any) => client.put(`/crm/contacts/${id}`, d).then((r) => r.data),
  toggleContact: (id: string) => client.patch(`/crm/contacts/${id}/toggle-active`).then((r) => r.data),

  // Locations
  listLocations: (entity_type: string, entity_id: string) =>
    client.get('/crm/locations', { params: { entity_type, entity_id } }).then((r) => r.data),
  createLocation: (d: any) => client.post('/crm/locations', d).then((r) => r.data),
  updateLocation: (id: string, d: any) => client.put(`/crm/locations/${id}`, d).then((r) => r.data),
  deleteLocation: (id: string) => client.delete(`/crm/locations/${id}`).then((r) => r.data),

  // Preferred products
  listPreferredProducts: (customer_id: string) =>
    client.get(`/crm/preferred-products/${customer_id}`).then((r) => r.data),
  createPreferredProduct: (d: any) => client.post('/crm/preferred-products', d).then((r) => r.data),
  updatePreferredProduct: (id: string, d: any) => client.put(`/crm/preferred-products/${id}`, d).then((r) => r.data),
  deletePreferredProduct: (id: string) => client.delete(`/crm/preferred-products/${id}`).then((r) => r.data),

  // Communication log
  listCommunications: (customer_id: string) =>
    client.get(`/crm/communications/${customer_id}`).then((r) => r.data),
  logCommunication: (d: any) => client.post('/crm/communications', d).then((r) => r.data),

  // Follow-up tasks
  listFollowups: (params?: { customer_id?: string; status?: string }) =>
    client.get('/crm/followups', { params }).then((r) => r.data),
  createFollowup: (d: any) => client.post('/crm/followups', d).then((r) => r.data),
  updateFollowupStatus: (id: string, status: string) =>
    client.patch(`/crm/followups/${id}/status`, null, { params: { status } }).then((r) => r.data),

  // Research
  getResearch: (customer_id: string) =>
    client.get(`/crm/research/${customer_id}`).then((r) => r.data),
  runResearch: (customer_id: string) =>
    client.post(`/crm/research/${customer_id}/run`).then((r) => r.data),
};

// ── Workflow triggers ──────────────────────────────────────────────────────
export const workflowApi = {
  triggerOutboundSales: (customer_id: string) =>
    client.post('/agents/workflows/outbound-sales', { customer_id }).then((r) => r.data),
  triggerInboundSales: (d: { enquiry_text: string; channel?: string; sender_email?: string; customer_id?: string }) =>
    client.post('/agents/workflows/inbound-sales', d).then((r) => r.data),
  triggerResearch: (customer_id: string) =>
    client.post(`/agents/workflows/research/${customer_id}`).then((r) => r.data),
  triggerInventoryReorder: (reorder_levels?: Record<string, number>) =>
    client.post('/agents/workflows/inventory-reorder', { reorder_levels }).then((r) => r.data),
  logCommunication: (d: { user_message: string; conversation_history?: any[]; customer_id?: string }) =>
    client.post('/agents/workflows/communication-log', d).then((r) => r.data),
};

// ── Holistic Cutting Plan ──────────────────────────────────────────────────
export const holisticPlanApi = {
  getPlan: (planning_days = 7, kerf_mm = 3.0, confirm_scrap?: string[], selected_piece_keys?: string[]) =>
    client.post('/production-planning/holistic-cutting-plan', { planning_days, kerf_mm, confirm_scrap, selected_piece_keys: selected_piece_keys || [] }).then((r) => r.data),
  confirmScrap: (board_ids: string[], planning_days = 7) =>
    client.post('/production-planning/holistic-cutting-plan/confirm-scrap', { board_ids, planning_days }).then((r) => r.data),
};

// ── Conversion Orders ──────────────────────────────────────────────────────
export const conversionApi = {
  list: (status?: string) =>
    client.get('/conversion-orders', { params: { status } }).then((r) => r.data),
  get: (id: string) =>
    client.get(`/conversion-orders/${id}`).then((r) => r.data),
  create: (d: any) =>
    client.post('/conversion-orders', d).then((r) => r.data),
  approve: (id: string) =>
    client.post(`/conversion-orders/${id}/approve`).then((r) => r.data),
  completeStep: (id: string, stepId: string, d: any) =>
    client.post(`/conversion-orders/${id}/steps/${stepId}/complete`, d).then((r) => r.data),
  complete: (id: string) =>
    client.post(`/conversion-orders/${id}/complete`).then((r) => r.data),
  cancel: (id: string) =>
    client.post(`/conversion-orders/${id}/cancel`).then((r) => r.data),
};
