# Frontend TODO — Pending UI Work

> Created: April 2026
> Context: Backend APIs are fully built. Frontend needs to catch up.

---

## 1. Agent Hub — Update Workflow Data

**File:** `woodpack-ai/frontend/src/pages/AgentHubPage.tsx`

**What's wrong:** The `WORKFLOW_DATA` array (line ~5-50) and `AGENTS` array only show the old workflows. The new agents (outbound sales, inbound sales, research, inventory reorder, communication log) are built in the backend but not reflected in the frontend.

**What to do:**
- Update `WORKFLOW_DATA` to include all 7 workflows from `WORKFLOWS.md`
- Add conversion order workflow (workflow 8) to the data
- Update `AGENTS` array to show the new workflow names per agent
- The `downloadWorkflowCSV()` function uses `WORKFLOW_DATA` so it will auto-update

**Backend APIs already built:**
- `POST /agents/workflows/outbound-sales` — trigger outbound sales for a lead
- `POST /agents/workflows/inbound-sales` — handle inbound enquiry
- `POST /agents/workflows/research/{customer_id}` — run research
- `POST /agents/workflows/inventory-reorder` — check reorder levels
- `POST /agents/workflows/communication-log` — log phone/meeting via chat

**Frontend client methods already built:** `workflowApi` in `client.ts`

---

## 2. Conversion Orders Page (NEW)

**File to create:** `woodpack-ai/frontend/src/pages/ConversionOrdersPage.tsx`

**What it needs:**

### 2a. List view
- Table of all conversion orders with: order_number, status badge, source (SYSTEM/MANUAL), total_input_cft, total_output_cft, waste_pct, operations count, created_at
- Filter by status: DRAFT / APPROVED / IN_PROGRESS / COMPLETED / CANCELLED
- "Create Manual Plan" button

### 2b. Detail view (expand or separate page)
- **Header:** order number, status, metrics summary (input/output/waste/ops)
- **Input Lots section:** table of inventory lots being consumed, with dimensions, qty_cft, blocked status
- **Cascaded Steps section:** This is the key UI. For each step:
  - Show input dimensions (L×W×T) and qty
  - Show operation name (HT, CUT_LENGTH, CUT_WIDTH, CUT_THICKNESS, PLANE)
  - Show output pieces from this step, each classified as:
    - 🟢 BOM_SIZE (green) — matches a BOM target
    - 🟡 MATERIAL (amber) — can be further cut to BOM sizes
    - 🔴 SCRAP (red) — cannot be used
  - Show kerf loss at this step (CFT)
  - Show step status (PENDING / IN_PROGRESS / COMPLETED)
  - "Complete Step" button with:
    - Production loss input (actual_loss_cft)
    - Output qty adjustment (reduce if pieces were damaged)
- **Dependencies section:** linked customer orders

### 2c. Approve flow
- "Approve" button on DRAFT orders → calls `POST /conversion-orders/{id}/approve`
- Shows confirmation: "This will block X CFT of input inventory and project Y CFT of BOM output"

### 2d. Step-by-step execution
- Each step has a "Complete" button
- On complete: user enters actual_loss_cft, can adjust output qty
- Calls `POST /conversion-orders/{id}/steps/{step_id}/complete`
- "Complete All" button for bulk completion

### 2e. Manual plan creation
- Form to add input lots (select from inventory)
- Form to add steps (select operation, input dimensions)
- Form to add output pieces (dimensions, classification, qty)
- "Copy from scenario" button — copies a holistic plan scenario into the manual form
- On save: calls `POST /conversion-orders` with source="MANUAL"

### 2f. Integration with Holistic Cutting Plan tab
- In `ProductionPlanPage.tsx` → `HolisticCuttingTab`, add a "Create Conversion Order" button per scenario
- When clicked: takes the scenario data and calls `POST /conversion-orders` with the scenario's input lots, steps, and output pieces pre-filled

**Backend APIs already built:** `conversionApi` in `client.ts`

---

## 3. Wire Conversion Orders into App.tsx

**File:** `woodpack-ai/frontend/src/App.tsx`

**What to do:**
- Import `ConversionOrdersPage`
- Add nav link: `<NavLink to="/conversion-orders">Conversion Orders</NavLink>`
- Add route: `<Route path="/conversion-orders" element={<ProtectedRoute><ConversionOrdersPage /></ProtectedRoute>} />`

---

## 4. Update WORKFLOWS.md

**File:** `woodpack-ai/WORKFLOWS.md`

**What to add:**
- Workflow 8: Conversion Order Lifecycle
  - DRAFT → APPROVED (blocks input, projects output) → IN_PROGRESS (steps executing) → COMPLETED (output realized)
  - Step-by-step execution with loss tracking
  - Dependency management with customer orders
  - Manual plan creation option

---

## 5. Inventory Page — Show Projected Qty

**File:** `woodpack-ai/frontend/src/pages/InventoryPage.tsx`

**What to do:**
- Add "Projected" column to inventory table showing `quantity_projected`
- Show "Total Available" = quantity_available + quantity_projected (with projected in a different color)
- Add "BOM Classification" badge per row (from `/production-planning/inventory-bom-classification` endpoint)

---

## 6. Production Plan Page — "Create Conversion Order" from Scenario

**File:** `woodpack-ai/frontend/src/pages/ProductionPlanPage.tsx`

**What to do:**
- In `HolisticCuttingTab`, add a "Create Conversion Order" button on each scenario card
- When clicked: transform the scenario data into the `ConversionOrderIn` schema and call `conversionApi.create()`
- Show success message with link to the new conversion order

---

## Backend Status (all built and working)

| Component | Status |
|-----------|--------|
| ConversionOrder model | ✅ Built |
| ConversionInputLot model | ✅ Built |
| ConversionStep model | ✅ Built |
| ConversionOutputPiece model | ✅ Built |
| ConversionOrderDependency model | ✅ Built |
| Inventory.quantity_projected | ✅ Built + migrated |
| CRUD API | ✅ Built |
| Approve API (blocks inventory) | ✅ Built |
| Step complete API (moves projected→available) | ✅ Built |
| Complete/Cancel API | ✅ Built |
| Frontend client methods | ✅ Built |
| Holistic planner (3 scenarios) | ✅ Built |
| Inventory BOM classification endpoint | ✅ Built |
| 5 new LangGraph agents | ✅ Built |
| 5 workflow API endpoints | ✅ Built |
| CRM API (contacts, locations, research) | ✅ Built |
| Agent Knowledge API + chat | ✅ Built |

---

## Build Order (recommended)

1. **ConversionOrdersPage** — most critical, enables the full conversion workflow
2. **Wire into App.tsx** — nav + route
3. **HolisticCuttingTab "Create Order" button** — connects planner to conversion orders
4. **AgentHub workflow data update** — cosmetic but important for visibility
5. **Inventory page projected qty** — nice to have
6. **WORKFLOWS.md update** — documentation
