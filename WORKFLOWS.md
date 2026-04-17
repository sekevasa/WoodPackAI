# WoodPack AI — Agent Workflows

> Last updated: April 2026  
> This document defines all agent-supported workflows, their triggers, steps, human-in-the-loop gates, and current build status.

---

## Sales Agent Workflows

### 1. Outbound Sales — Target Pipeline

**Trigger:** User adds a lead manually via the CRM page (single form or CSV bulk import).

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | User | Add lead with company details, contacts, location, current supplier, preferred products | — |
| 2 | Agent | Research lead on internet (Tavily) — build company profile | No (auto) |
| 3 | Agent | Compose personalised outbound email: introduce company → offer specific product → request meeting | — |
| 4 | User | Review and approve draft email | ✅ Required |
| 5 | Agent | Send email (Gmail) or create WhatsApp draft | — |
| 6 | Agent | Monitor for positive response; notify user | No (auto) |
| 7 | Agent | Maintain communication log; schedule follow-ups per lead config | — |
| 8 | User | Mark lead as converted or inactive | ✅ Required |

**Notes:**
- Primary contact in To, secondary contacts in CC
- Follow-up frequency and max follow-ups configurable per lead
- Each follow-up creates a task/reminder with a pre-composed draft
- Auto-send configurable later via Agent Hub chat/train

---

### 2. Inbound Sales — Customer Enquiry

**Trigger:** Customer enquiry received via email, WhatsApp, or phone (logged via Agent Hub chat).

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | System | Detect if sender is existing customer or new lead | No (auto) |
| 1a | Agent | If new: log as lead, run research | No (auto) |
| 1b | System | If existing customer: skip lead logging | — |
| 2 | Agent | Parse enquiry — extract product, quantity, dimensions, delivery date | No (LLM) |
| 3 | Agent | Run pricing engine — generate quote using BOM + species costs | No (auto) |
| 4 | Agent | Check production feasibility and earliest delivery date | No (auto) |
| 5 | Agent | Compose response email with quote, delivery date, payment terms | No (LLM) |
| 6 | User | Review and approve response | ✅ Required |
| 7 | Agent | Send email / WhatsApp draft | — |
| 8 | User | Accept quote: upload PO or create order (with risk-approval option) | ✅ Required |
| 9 | System | Convert quote to confirmed Sales Order | No (auto) |

**Notes:**
- Pricing engine uses BOM-based material cost + species costs + delivery/handling/overhead/profit config
- Agent addresses customer by first name using contact records
- Communication logged against customer record

---

### 3. Lead Research (Periodic)

**Trigger:** Scheduled (monthly or quarterly per lead/customer config) or manual from CRM page.

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | Agent | Search internet for company news, updates, packaging needs (Tavily) | No (auto) |
| 2 | Agent | Append timestamped research note to customer record | No (auto) |
| 3 | Agent | Refresh company profile summary (LLM) using all accumulated notes | No (LLM) |
| 4 | System | Update `last_researched_at` on customer record | No (auto) |

**Notes:**
- Research is used to personalise all future communications
- Profile is a living document — each run appends, never replaces raw notes

---

## Production Agent Workflows

### 4. Production Feasibility & Scheduling

**Trigger:** Inbound Sales workflow (step 4) or manual trigger from Production Plan page.

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | Agent | Run 3D cutting stock solver per material in BOM | No (deterministic) |
| 2 | Agent | Identify material shortfalls → raise procurement requests | No (deterministic) |
| 3 | Agent | Schedule all operations respecting machine + worker capacity | No (deterministic) |
| 4 | Agent | Compute earliest delivery date (+ 1 QC buffer day) | No (deterministic) |
| 5 | Agent | Summarise feasibility for Sales Agent (LLM) | No (LLM) |

**Notes:**
- LLM only called for the human-readable summary (step 5)
- All scheduling and cutting stock is deterministic code — no LLM

---

### 5. Inventory Reorder & Cutting Stock Planning

**Trigger:** Reorder level breach detected or manual trigger.

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | System | Detect inventory below reorder level | No (auto) |
| 2 | Agent | Run cutting stock solver to plan conversions from available stock | No (deterministic) |
| 3 | Agent | Identify what needs to be procured vs. converted | No (deterministic) |
| 4 | Agent | Raise procurement request for shortfalls | — |
| 5 | User | Review and approve procurement plan | ✅ Required |

---

## Procurement Agent Workflows

### 6. Purchase Order Generation

**Trigger:** Procurement request from Production Agent (workflow 4 or 5).

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | Agent | Check existing open POs — can they cover the shortfall? | No (deterministic) |
| 2 | Agent | Select best supplier (preferred > price > lead time) | No (deterministic) |
| 3 | Agent | Draft PO email to supplier | No (LLM) |
| 4 | User | Review and approve PO email | ✅ Required |
| 5 | Agent | Send PO via Gmail or WhatsApp draft | — |
| 6 | Agent | Track lead time; notify Production Agent of expected arrival | No (auto) |

**Notes:**
- Preferred supplier tolerance configurable via Agent Config (default: 15% price premium)
- Primary supplier contact in To, secondary in CC

---

## Communication & Follow-up (Cross-workflow)

### 7. Phone / Meeting Log via Agent Hub

**Trigger:** User types a conversation summary into Agent Hub chat.

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | User | Describe conversation in Agent Hub chat | — |
| 2 | Agent | Detect workflow context (sales, procurement, general) | No (LLM) |
| 3 | Agent | Ask follow-up questions to fill required fields | No (LLM) |
| 4 | Agent | Log structured communication record against customer | No (auto) |
| 5 | Agent | If follow-up needed: create task/reminder with draft | No (auto) |
| 6 | User | Act on task (approve draft, send, or skip) | ✅ Required |

---

## Production Agent Workflows (continued)

### 8. Conversion Order Lifecycle

**Trigger:** Created from Holistic Cutting Plan scenario or manual entry on Conversion Orders page.

| Step | Actor | Action | Human Gate? |
|------|-------|--------|-------------|
| 1 | System | Create conversion order from holistic cutting plan scenario or manual entry (DRAFT) | No (auto) |
| 2 | User | Review conversion order: input lots, cascaded steps, output pieces, waste metrics | ✅ Required |
| 3 | User | Approve order — blocks input inventory (quantity_reserved), projects BOM output (quantity_projected) | ✅ Required |
| 4 | User | Execute steps one-by-one: report production loss (actual_loss_cft), adjust output qty | ✅ Required |
| 5 | System | On step complete: move BOM output from quantity_projected → quantity_available | No (auto) |
| 6 | System | On all steps complete: deduct input inventory, fulfil customer order dependencies | No (auto) |

**Lifecycle:**
```
DRAFT → APPROVED (blocks input, projects output) → IN_PROGRESS (steps executing) → COMPLETED (output realized)
                                                                                  → CANCELLED (unblocks input, removes projected)
```

**Notes:**
- Each step tracks kerf loss and production loss separately
- Output pieces classified as BOM_SIZE (green), MATERIAL (amber), or SCRAP (red)
- Manual plan creation allows user to define custom input lots, steps, and output pieces
- "Complete All" button available for bulk step completion
- Dependencies link conversion orders to customer sales orders

---

## Planned / Future Workflows

| Workflow | Agent | Status |
|----------|-------|--------|
| Outbound Sales — Researched (geo-based lead discovery) | Sales | Deferred |
| WhatsApp Business API integration | Sales / Procurement | Planned |
| Auto-send follow-ups (configurable via Agent Hub) | Sales | Planned |
| Tally sync for invoice reconciliation | System | Partial |
| Customer portal — order tracking | System | Built |

---

## Entity Lifecycle

```
Lead (ACTIVE) 
  → [research + outreach] 
  → Lead (ACTIVE, follow-ups running)
  → [quote accepted / PO received]
  → Customer (CONVERTED)
  → [ongoing orders]
  → Customer (ACTIVE)

Lead (ACTIVE) → [no response after max follow-ups] → Lead (INACTIVE)
```

---

## Human-in-the-Loop Summary

All outbound communications require human approval before sending. The system will never send an email or WhatsApp message autonomously unless explicitly configured via Agent Hub chat/train (future capability).

| Action | Approval Required |
|--------|------------------|
| Send quote email to customer | ✅ |
| Send follow-up email | ✅ |
| Send PO to supplier | ✅ |
| Convert lead to customer | ✅ |
| Create sales order from quote | ✅ |
| Run research | No (on-demand or scheduled) |
| Log communication | No |
| Schedule follow-up task | No |
