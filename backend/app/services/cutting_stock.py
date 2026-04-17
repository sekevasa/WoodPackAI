"""
3D Cutting Stock Solver for timber/board stock.

Real-world model:
  - Stock is a rectangular solid (length × width × thickness).
  - Cuts are guillotine cuts along the length axis first, then width.
  - Thickness must match (or be ripped down) — we treat thickness as a
    material-type constraint, not a packing dimension.
  - The 2D packing problem is therefore: fit required (length × width)
    rectangles onto a stock face of (stock_length × stock_width), using
    a guillotine / shelf-based heuristic.
  - Multiple distinct piece types from the same BOM are packed together
    onto the same stock units to minimise waste.

Algorithm: First-Fit Decreasing Height (FFDH) shelf packing on each
stock face, with a kerf allowance between every cut.

Units: all dimensions in mm.  CFT conversion applied at output.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional
import math


# ── Data classes ───────────────────────────────────────────────────────────

@dataclass
class RequiredPiece:
    """One distinct piece type needed from a BOM item."""
    piece_id: str           # e.g. "stringer_1200x100"
    material_name: str
    length_mm: float
    width_mm: float
    thickness_mm: float
    quantity: int           # how many of this piece are needed
    tolerance_pct: float = 2.0

    @property
    def eff_length(self) -> float:
        return self.length_mm * (1 - self.tolerance_pct / 100)

    @property
    def eff_width(self) -> float:
        return self.width_mm * (1 - self.tolerance_pct / 100)

    @property
    def volume_mm3(self) -> float:
        return self.length_mm * self.width_mm * self.thickness_mm


@dataclass
class StockBoard:
    """One type of stock available in inventory."""
    material_name: str
    length_mm: float
    width_mm: float
    thickness_mm: float
    available_qty: float    # number of boards (or CFT — see note below)
    unit: str               # "CFT" or "SQFT" or "PCS"

    @property
    def face_area_mm2(self) -> float:
        return self.length_mm * self.width_mm

    @property
    def volume_mm3(self) -> float:
        return self.length_mm * self.width_mm * self.thickness_mm

    @property
    def volume_cft(self) -> float:
        return self.volume_mm3 / 28_316_846.6  # mm³ → CFT


@dataclass
class _Shelf:
    """A horizontal strip on a stock face used by FFDH."""
    y_start: float          # mm from bottom of face
    height: float           # = tallest piece placed so far (width dimension)
    x_cursor: float = 0.0   # next available x position

    def remaining_width(self, stock_length: float) -> float:
        return stock_length - self.x_cursor


@dataclass
class _StockFace:
    """Tracks packing state for one physical stock board."""
    board: StockBoard
    shelves: list[_Shelf] = field(default_factory=list)
    y_cursor: float = 0.0   # next available y (width direction)
    placements: list[dict] = field(default_factory=list)

    def remaining_height(self) -> float:
        return self.board.width_mm - self.y_cursor


@dataclass
class CutPlacement:
    piece_id: str
    stock_board_index: int
    x_mm: float
    y_mm: float
    length_mm: float
    width_mm: float


@dataclass
class CuttingPlan:
    """Full output of the solver."""
    feasible: bool
    message: str
    # How many stock boards are consumed
    boards_used: int
    # Total stock volume in CFT
    total_stock_cft: float
    # Total useful piece volume in CFT
    total_piece_cft: float
    waste_pct: float
    # Per-board cut layout
    board_layouts: list[dict]
    # Procurement shortfall (if inventory insufficient)
    shortfall_boards: float
    shortfall_cft: float
    # Summary per piece type
    piece_summary: list[dict]


# ── Solver ─────────────────────────────────────────────────────────────────

KERF_MM = 3.0   # saw blade width


def solve(
    pieces: list[RequiredPiece],
    stock: StockBoard,
    kerf_mm: float = KERF_MM,
) -> CuttingPlan:
    """
    Pack all required pieces onto stock boards using FFDH shelf packing.

    Thickness compatibility: pieces whose thickness_mm > stock.thickness_mm
    cannot be cut from this stock — they are flagged as infeasible.

    Returns a CuttingPlan with full layout and waste metrics.
    """
    if not pieces:
        return CuttingPlan(
            feasible=True, message="No pieces required.",
            boards_used=0, total_stock_cft=0, total_piece_cft=0,
            waste_pct=0, board_layouts=[], shortfall_boards=0,
            shortfall_cft=0, piece_summary=[],
        )

    # Validate thickness compatibility
    incompatible = [
        p for p in pieces
        if p.thickness_mm > stock.thickness_mm * (1 + p.tolerance_pct / 100)
    ]
    if incompatible:
        names = ", ".join(p.piece_id for p in incompatible)
        return CuttingPlan(
            feasible=False,
            message=f"Pieces {names} require thickness > stock thickness ({stock.thickness_mm}mm). "
            "Use thicker stock or rip-down operation.",
            boards_used=0, total_stock_cft=0, total_piece_cft=0,
            waste_pct=0, board_layouts=[], shortfall_boards=0,
            shortfall_cft=0, piece_summary=[],
        )

    # Expand piece list (one entry per individual piece, sorted by width desc = FFDH)
    expanded: list[RequiredPiece] = []
    for p in pieces:
        for _ in range(p.quantity):
            expanded.append(p)
    expanded.sort(key=lambda p: p.eff_width, reverse=True)

    faces: list[_StockFace] = []
    unplaced: list[RequiredPiece] = []

    for piece in expanded:
        pl = piece.eff_length + kerf_mm
        pw = piece.eff_width + kerf_mm

        # Piece must fit within a single board face
        if pl > stock.length_mm or pw > stock.width_mm:
            # Try rotating 90° (swap length/width)
            if piece.eff_width + kerf_mm <= stock.length_mm and piece.eff_length + kerf_mm <= stock.width_mm:
                pl, pw = piece.eff_width + kerf_mm, piece.eff_length + kerf_mm
            else:
                unplaced.append(piece)
                continue

        placed = False

        # Try existing faces
        for face in faces:
            if _try_place(face, piece, pl, pw, stock.length_mm, stock.width_mm):
                placed = True
                break

        if not placed:
            # Open a new board
            new_face = _StockFace(board=stock)
            if _try_place(new_face, piece, pl, pw, stock.length_mm, stock.width_mm):
                faces.append(new_face)
                placed = True
            else:
                unplaced.append(piece)

    if unplaced:
        ids = list({p.piece_id for p in unplaced})
        return CuttingPlan(
            feasible=False,
            message=f"Cannot fit pieces {ids} onto stock {stock.length_mm}×{stock.width_mm}mm. "
            "Piece dimensions exceed stock face — check BOM dimensions vs stock size.",
            boards_used=len(faces),
            total_stock_cft=0, total_piece_cft=0, waste_pct=0,
            board_layouts=[], shortfall_boards=0, shortfall_cft=0,
            piece_summary=[],
        )

    # ── Metrics ────────────────────────────────────────────────────────────
    boards_used = len(faces)
    total_stock_vol = boards_used * stock.volume_mm3
    total_piece_vol = sum(p.volume_mm3 for p in expanded)
    waste_pct = round((1 - total_piece_vol / total_stock_vol)
                      * 100, 2) if total_stock_vol else 0
    total_stock_cft = round(total_stock_vol / 28_316_846.6, 4)
    total_piece_cft = round(total_piece_vol / 28_316_846.6, 4)

    # Check inventory sufficiency
    # available_qty is in CFT — convert boards_used to CFT for comparison
    shortfall_cft = max(0.0, round(total_stock_cft - stock.available_qty, 4))
    shortfall_boards = math.ceil(
        shortfall_cft / stock.volume_cft) if shortfall_cft > 0 else 0

    # Build board layouts
    board_layouts = []
    for i, face in enumerate(faces):
        board_layouts.append({
            "board_index": i + 1,
            "stock_length_mm": stock.length_mm,
            "stock_width_mm": stock.width_mm,
            "stock_thickness_mm": stock.thickness_mm,
            "placements": face.placements,
            "utilisation_pct": round(
                sum(p["length_mm"] * p["width_mm"] for p in face.placements)
                / stock.face_area_mm2 * 100, 2
            ),
        })

    # Piece summary
    piece_counts: dict[str, dict] = {}
    for p in expanded:
        if p.piece_id not in piece_counts:
            piece_counts[p.piece_id] = {
                "piece_id": p.piece_id,
                "material": p.material_name,
                "length_mm": p.length_mm,
                "width_mm": p.width_mm,
                "thickness_mm": p.thickness_mm,
                "quantity": 0,
            }
        piece_counts[p.piece_id]["quantity"] += 1

    feasible_msg = (
        f"Plan OK: {boards_used} boards, {waste_pct}% waste, "
        f"{total_stock_cft} CFT required"
    )
    if shortfall_cft > 0:
        feasible_msg += f" — ⚠ {shortfall_cft} CFT short in inventory"

    return CuttingPlan(
        feasible=shortfall_cft == 0,
        message=feasible_msg,
        boards_used=boards_used,
        total_stock_cft=total_stock_cft,
        total_piece_cft=total_piece_cft,
        waste_pct=waste_pct,
        board_layouts=board_layouts,
        shortfall_boards=shortfall_boards,
        shortfall_cft=shortfall_cft,
        piece_summary=list(piece_counts.values()),
    )


def _try_place(
    face: _StockFace,
    piece: RequiredPiece,
    pl: float,   # effective length + kerf
    pw: float,   # effective width + kerf
    stock_length: float,
    stock_width: float,
) -> bool:
    """
    Try to place piece on an existing shelf (FFDH).
    If no shelf fits, open a new shelf if height allows.
    Returns True if placed.
    """
    # Try existing shelves
    for shelf in face.shelves:
        if shelf.remaining_width(stock_length) >= pl and shelf.height >= pw:
            _place_on_shelf(face, shelf, piece, pl, pw)
            return True

    # Open new shelf
    if face.remaining_height() >= pw:
        new_shelf = _Shelf(y_start=face.y_cursor, height=pw)
        face.shelves.append(new_shelf)
        face.y_cursor += pw
        _place_on_shelf(face, new_shelf, piece, pl, pw)
        return True

    return False


def _place_on_shelf(
    face: _StockFace,
    shelf: _Shelf,
    piece: RequiredPiece,
    pl: float,
    pw: float,
) -> None:
    face.placements.append({
        "piece_id": piece.piece_id,
        "material": piece.material_name,
        "x_mm": round(shelf.x_cursor, 1),
        "y_mm": round(shelf.y_start, 1),
        "length_mm": piece.length_mm,
        "width_mm": piece.width_mm,
        "thickness_mm": piece.thickness_mm,
    })
    shelf.x_cursor += pl
    # Shelf height is the max piece width placed on it
    shelf.height = max(shelf.height, pw)


# ── Multi-material order solver ────────────────────────────────────────────

def solve_order(
    bom_items: list[dict],
    inventory: list[dict],
    quantity: int,
    kerf_mm: float = KERF_MM,
) -> dict:
    """
    Solve cutting stock for a full order (multiple BOM items, multiple materials).

    bom_items: list of {
        material_name, quantity (per unit), unit,
        req_length_mm, req_width_mm, req_thickness_mm, tolerance_pct
    }
    inventory: list of {
        material_name, quantity_available, quantity_reserved,
        quantity_in_seasoning, unit, length_mm, width_mm, thickness_mm
    }
    quantity: order quantity (number of finished products)

    Returns per-material cutting plans + overall feasibility + procurement list.
    """
    # Group BOM items by material
    material_pieces: dict[str, list[RequiredPiece]] = {}
    for idx, item in enumerate(bom_items):
        mat = item.get("material_name", "")
        if not item.get("req_length_mm") or not item.get("req_width_mm") or not item.get("req_thickness_mm"):
            # No dimensions — use volumetric estimate only
            continue
        piece = RequiredPiece(
            piece_id=f"{mat}_{idx}_{item.get('req_length_mm')}x{item.get('req_width_mm')}x{item.get('req_thickness_mm')}",
            material_name=mat,
            length_mm=float(item["req_length_mm"]),
            width_mm=float(item["req_width_mm"]),
            thickness_mm=float(item["req_thickness_mm"]),
            quantity=int(item.get("quantity", 1) * quantity),
            tolerance_pct=float(item.get("tolerance_pct", 2.0)),
        )
        material_pieces.setdefault(mat, []).append(piece)

    # Build inventory lookup
    inv_map: dict[str, dict] = {}
    for inv in inventory:
        inv_map[inv["material_name"]] = inv

    results: dict[str, dict] = {}
    procurement_needed: list[dict] = []
    overall_feasible = True

    for mat, pieces in material_pieces.items():
        inv = inv_map.get(mat)
        if not inv:
            overall_feasible = False
            procurement_needed.append({
                "material_name": mat,
                "reason": "Not in inventory",
                "shortfall_cft": sum(
                    p.volume_mm3 * p.quantity / 28_316_846.6 for p in pieces
                ),
            })
            results[mat] = {
                "feasible": False,
                "message": f"Material '{mat}' not found in inventory.",
                "plan": None,
            }
            continue

        free_qty = inv.get("quantity_available", 0) - \
            inv.get("quantity_reserved", 0)
        stock = StockBoard(
            material_name=mat,
            length_mm=float(inv.get("length_mm") or 3000),
            width_mm=float(inv.get("width_mm") or 300),
            thickness_mm=float(inv.get("thickness_mm") or 100),
            available_qty=max(free_qty, 0),
            unit=inv.get("unit", "CFT"),
        )

        plan = solve(pieces, stock, kerf_mm=kerf_mm)
        results[mat] = {
            "feasible": plan.feasible,
            "message": plan.message,
            "plan": {
                "boards_used": plan.boards_used,
                "total_stock_cft": plan.total_stock_cft,
                "total_piece_cft": plan.total_piece_cft,
                "waste_pct": plan.waste_pct,
                "shortfall_cft": plan.shortfall_cft,
                "shortfall_boards": plan.shortfall_boards,
                "board_layouts": plan.board_layouts,
                "piece_summary": plan.piece_summary,
            },
        }

        if not plan.feasible or plan.shortfall_cft > 0:
            overall_feasible = False
            if plan.shortfall_cft > 0:
                procurement_needed.append({
                    "material_name": mat,
                    "reason": "Inventory insufficient",
                    "shortfall_cft": plan.shortfall_cft,
                    "shortfall_boards": plan.shortfall_boards,
                })

    # Also handle BOM items without dimensions (volumetric check only)
    for item in bom_items:
        mat = item.get("material_name", "")
        if item.get("req_length_mm") and item.get("req_width_mm") and item.get("req_thickness_mm"):
            continue  # already handled above
        needed_qty = item.get("quantity", 0) * quantity
        inv = inv_map.get(mat)
        free = (inv.get("quantity_available", 0) -
                inv.get("quantity_reserved", 0)) if inv else 0
        if free < needed_qty:
            shortfall = round(needed_qty - free, 3)
            overall_feasible = False
            procurement_needed.append({
                "material_name": mat,
                "reason": "Volumetric shortfall (no dimensions specified)",
                "shortfall_cft": shortfall,
                "shortfall_boards": 0,
            })
            results.setdefault(mat, {
                "feasible": False,
                "message": f"Insufficient stock: need {needed_qty}, have {free} {item.get('unit', 'CFT')}",
                "plan": None,
            })

    return {
        "feasible": overall_feasible,
        "per_material": results,
        "procurement_needed": procurement_needed,
    }


# ── Backward-compat shim (used by production_agent.py) ────────────────────

# Keep old names so existing callers don't break
Piece = RequiredPiece
StockUnit = StockBoard


def solve_cutting_stock(
    required_pieces: list[RequiredPiece],
    stock: StockBoard,
    kerf_mm: float = KERF_MM,
) -> CuttingPlan:
    return solve(required_pieces, stock, kerf_mm)


def estimate_material_for_order(
    bom_items: list[dict],
    inventory: list[dict],
    quantity: int,
) -> dict:
    """Volumetric material estimate (no geometry)."""
    requirements: dict[str, float] = {}
    for item in bom_items:
        mat = item["material_name"]
        requirements[mat] = requirements.get(
            mat, 0) + item["quantity"] * quantity

    available: dict[str, float] = {}
    for inv in inventory:
        mat = inv["material_name"]
        available[mat] = inv.get("quantity_available", 0) - \
            inv.get("quantity_reserved", 0)

    shortfall = {
        mat: round(needed - available.get(mat, 0), 3)
        for mat, needed in requirements.items()
        if available.get(mat, 0) < needed
    }
    return {
        "requirements": requirements,
        "available": available,
        "shortfall": shortfall,
        "fully_covered": len(shortfall) == 0,
    }
