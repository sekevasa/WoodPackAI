# Import all models so SQLAlchemy registers them
from app.models.master import (
    Customer, Supplier, Material, SupplierMaterial,
    Machine, WorkerRole, Product, BOM, BOMItem, BOMOperation
)
from app.models.inventory import Inventory, SeasoningBatch, WastageLog
from app.models.orders import (
    SalesOrder, SalesOrderItem, ProductionJob,
    ProductionStep, PurchaseOrder, PurchaseOrderItem
)
from app.models.agent import AgentThread, AgentMessage, ApprovalRequest, EmailDraft, AgentKnowledge
from app.models.pricing import Species, CustomerProductMapping, PricingConfig, CostPerCFT
from app.models.inventory_orders import InventoryOrder, InventoryOrderItem, ItemSuspense, SuspenseAction
from app.models.crm import (
    ContactRole, Contact, EntityLocation, LeadPreferredProduct,
    ResearchNote, CommunicationLog, FollowUpTask,
)
from app.models.conversion_order import (
    ConversionOrder, ConversionInputLot, ConversionStep,
    ConversionOutputPiece, ConversionOrderDependency,
)

all_models = [
    Customer, Supplier, Material, SupplierMaterial,
    Machine, WorkerRole, Product, BOM, BOMItem, BOMOperation,
    Inventory, SeasoningBatch,
    SalesOrder, SalesOrderItem, ProductionJob,
    ProductionStep, PurchaseOrder, PurchaseOrderItem,
    AgentThread, AgentMessage, ApprovalRequest, EmailDraft, AgentKnowledge,
    WastageLog,
    Species, CustomerProductMapping, PricingConfig, CostPerCFT,
    InventoryOrder, InventoryOrderItem, ItemSuspense, SuspenseAction,
    ContactRole, Contact, EntityLocation, LeadPreferredProduct,
    ResearchNote, CommunicationLog, FollowUpTask,
    ConversionOrder, ConversionInputLot, ConversionStep,
    ConversionOutputPiece, ConversionOrderDependency,
]
