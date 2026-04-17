# WoodPack AI - Setup Guide

## Prerequisites
- Docker Desktop installed and running
- Node.js 20+ (for local frontend dev)
- Python 3.12+ (for local backend dev)
- A Google account for Gmail integration

---

## Step 1: Google Cloud Setup (Gmail + OAuth)

1. Go to https://console.cloud.google.com
2. Create a new project: "WoodPack AI"
3. Enable these APIs:
   - Gmail API
   - Google+ API (for OAuth profile)
4. Go to "OAuth consent screen":
   - User type: External
   - App name: WoodPack AI
   - Add your email as test user
5. Go to "Credentials" → "Create Credentials" → "OAuth 2.0 Client ID":
   - Application type: Web application
   - Authorized redirect URIs: `http://localhost:8000/api/auth/callback`
6. Copy the Client ID and Client Secret

---

## Step 2: Configure Environment

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env` and fill in:
- `GOOGLE_CLIENT_ID` — from Step 1
- `GOOGLE_CLIENT_SECRET` — from Step 1
- `GMAIL_USER_EMAIL` — the Gmail account agents will use
- `OPENAI_API_KEY` — from https://platform.openai.com/api-keys
- `SECRET_KEY` — any random string (use: python -c "import secrets; print(secrets.token_hex(32))")

---

## Step 3: Run with Docker

```bash
docker-compose up --build
```

- Backend: http://localhost:8000
- Frontend: http://localhost:3000
- API Docs: http://localhost:8000/docs

---

## Step 4: Local Development (without Docker)

### Backend
```bash
cd backend
python -m venv venv
venv\Scripts\activate        # Windows
pip install -r requirements.txt
cp .env.example .env         # fill in values
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install --legacy-peer-deps
npm start
```

---

## Step 5: Load Initial Data

Once running, go to http://localhost:3000/imports and upload Excel files in this order:

1. Material Catalog
2. Supplier Master
3. Customer Master
4. Machine Master
5. Worker Roles
6. Product Catalog
7. BOM Master (3-sheet Excel)
8. Inventory Snapshot
9. Supplier-Material Mapping

Then click "Sync from Tally" to load dummy customer/supplier data.

---

## Gmail Label Setup

On first login, the system will auto-create these Gmail labels:
- WoodPack/Sales
- WoodPack/Procurement
- WoodPack/Production

For existing emails, go to Emails page and use the label button to assign them to the right agent.

---

## Excel Template Column Reference

### BOM Master (3 sheets in one file)

**Sheet: BOM**
| product_name | version | is_custom | customer_drawing_ref | notes |

**Sheet: BOM_Items**
| bom_product_name | bom_version | material_name | quantity | unit | req_length_mm | req_width_mm | req_thickness_mm | tolerance_pct |

**Sheet: BOM_Operations**
| bom_product_name | bom_version | sequence | operation_name | operation_type | machine_type_required | worker_role_required | time_per_unit_hours | is_seasoning | seasoning_days |

**operation_type values:** CUTTING, SEASONING, PLANING, HEAT_STAMPING, NAILING, ASSEMBLY, QC

**material_type values:** LOG, TIMBER, PLYWOOD

**unit values:** CFT, SQFT

---

## Tally Integration (Future)

When TallyPrime is available on the network:
1. Enable Tally ODBC or XML server on port 9000
2. Set `TALLY_BASE_URL=http://<tally-host>:9000/tally` in .env
3. Set `TALLY_SYNC_ENABLED=true`
4. The `/api/imports/tally/sync` endpoint will switch from dummy to real data automatically
