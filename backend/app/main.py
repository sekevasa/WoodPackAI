from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from app.core.config import settings
from app.core.database import init_db
from app.core.events import manager          # shared singleton
from app.api import auth, agents, masters, imports, orders, inventory
from app.api import production_planning
from app.api import pipeline
from app.api import analytics
from app.api import metrics
from app.api import procurement
from app.api import customer_portal
from app.api import pricing
from app.api import inventory_orders
from app.api import knowledge
from app.api import crm
from app.api import conversion_orders


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(
    title="WoodPack AI",
    description="Multi-agent system for wooden packaging company operations",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.CORS_ORIGINS.split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Routers
app.include_router(auth.router, prefix="/api")
app.include_router(agents.router, prefix="/api")
app.include_router(masters.router, prefix="/api")
app.include_router(imports.router, prefix="/api")
app.include_router(orders.router, prefix="/api")
app.include_router(inventory.router, prefix="/api")
app.include_router(production_planning.router, prefix="/api")
app.include_router(pipeline.router, prefix="/api")
app.include_router(analytics.router, prefix="/api")
app.include_router(metrics.router, prefix="/api")
app.include_router(procurement.router, prefix="/api")
app.include_router(customer_portal.router, prefix="/api")
app.include_router(pricing.router, prefix="/api")
app.include_router(inventory_orders.router, prefix="/api")
app.include_router(knowledge.router, prefix="/api")
app.include_router(crm.router, prefix="/api")
app.include_router(conversion_orders.router, prefix="/api")


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """Real-time updates for agent activity."""
    await manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()  # keep alive
    except WebSocketDisconnect:
        manager.disconnect(websocket)


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "WoodPack AI"}
