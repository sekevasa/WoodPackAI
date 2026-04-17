"""
Holistic Cutting Stock Planner — v2

Redesigned to:
  1. Classify inventory as BOM-ready vs raw/non-BOM
  2. Deduct BOM-ready stock from demand first (zero operations needed)
  3. Plan cutting of raw stock to cover remaining demand
  4. Generate 3 "what-if" scenarios: min-operations, min-waste, balanced
  5. Mark one as recommended
  6. Produce rich output: inventory to pick, operations per lot, output pieces, waste metrics

Terminology:
  BOM-ready   — inventory item whose species/wood_code matches AND dimensions
                fall within BOM tolerance range. No cutting needed.
  Raw stock   — inventory item (LOG/TIMBER) that needs processing to become
                BOM-ready. Operations: HT (if required), Cut-Length, Cut-Width,
                Cut-Thickness (rip), Plane.
  Kerf waste  — material lost to saw blade on each cut (KERF_MM per cut face).
  Size waste  — remnant pieces too small for any BOM size after cutting.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Optional

KERF_MM = 3.0
MM3_PER_CFT = 28_316_846.6


# ── Data structures ────────────────────────────────────────────────────────

@dataclass
class BomTarget:
    """One required BOM piece size (aggregated across all orders)."""
    piece_key: str
    material_name: str
    species: str                    # wood code / species name
    length_mm: float
    width_mm: float
    thickness_mm: float
    total_qty: int
    heat_treatment_required: bool = False
    tolerance_pct: float = 2.0
    source_orders: list[str] = field(default_factory=list)

    @property
    def vol_mm3(self) -> float:
        return self.length_mm * self.width_mm * self.thickness_mm

    @property
    def total_vol_cft(self) -> float:
        return self.vol_mm3 * self.total_qty / MM3_PER_CFT

    def dim_min(self, dim: float) -> float:
        return dim * (1 - self.tolerance_pct / 100)

    def dim_max(self, dim: float) -> float:
        return dim * (1 + self.tolerance_pct / 100)


@dataclass
class InventoryLot:
    """One inventory record with its material properties."""
    inventory_id: str
    material_id: str
    material_name: str
    species: str
    length_mm: float
    width_mm: float
    thickness_mm: float
    heat_treated: bool
    free_qty_cft: float             # quantity_available - quantity_reserved
    unit: str
    material_type: str              # LOG | TIMBER | PLYWOOD

    @property
    def vol_per_board_mm3(self) -> float:
        return self.length_mm * self.width_mm * self.thickness_mm

    @property
    def vol_per_board_cft(self) -> float:
        return self.vol_per_board_mm3 / MM3_PER_CFT

    @property
    def estimated_boards(self) -> int:
        if self.vol_per_board_cft > 0:
            return max(1, int(self.free_qty_cft / self.vol_per_board_cft))
        return int(self.free_qty_cft)


@dataclass
class BomReadyMatch:
    """An inventory lot that already satisfies a BOM target."""
    lot: InventoryLot
    target: BomTarget
    available_qty: int              # how many BOM pieces this lot can supply
    covers_qty: int                 # how many we're allocating from it


@dataclass
class ProcessingLot:
    """A raw inventory lot selected for processing."""
    lot: InventoryLot
    qty_cft_to_use: float
    # ordered list: HT, CUT_LENGTH, CUT_WIDTH, CUT_THICKNESS, PLANE
    operations: list[str]
    # [{piece_key, qty, length_mm, width_mm, thickness_mm}]
    output_pieces: list[dict]
    boards_to_use: int = 1
    kerf_waste_cft: float = 0.0
    size_waste_cft: float = 0.0
    useful_cft: float = 0.0


@dataclass
class CuttingScenario:
    """One complete cutting plan scenario."""
    scenario_id: str
    label: str                      # "Min Operations" | "Min Waste" | "Balanced"
    description: str
    recommended: bool = False
    # Inputs
    bom_ready_allocations: list[BomReadyMatch] = field(default_factory=list)
    processing_lots: list[ProcessingLot] = field(default_factory=list)
    # Demand coverage
    demand_covered: dict[str, int] = field(
        default_factory=dict)  # piece_key -> qty covered
    demand_remaining: dict[str, int] = field(default_factory=dict)
    # Waste metrics
    total_input_cft: float = 0.0
    total_useful_cft: float = 0.0
    kerf_waste_cft: float = 0.0
    size_waste_cft: float = 0.0
    kerf_waste_pct: float = 0.0
    size_waste_pct: float = 0.0
    total_waste_pct: float = 0.0
    # Operations count
    total_operations: int = 0
    procurement_needed: list[dict] = field(default_factory=list)


# ── Species matching ───────────────────────────────────────────────────────

def _species_match(lot_species: str, target_species: str) -> bool:
    """
    Check if inventory species matches BOM target species.
    Matches on: exact string, wood_code prefix, or partial name.
    """
    if not lot_species or not target_species:
        return False
    ls = lot_species.strip().lower()
    ts = target_species.strip().lower()
    return ls == ts or ls.startswith(ts) or ts.startswith(ls)


def _dim_in_range(value: float, target: float, tolerance_pct: float) -> bool:
    """Check if a dimension is within tolerance of target."""
    lo = target * (1 - tolerance_pct / 100)
    hi = target * (1 + tolerance_pct / 100)
    return lo <= value <= hi


# ── BOM-ready classification ───────────────────────────────────────────────

def classify_inventory_against_bom(
    inventory_lots: list[InventoryLot],
    bom_targets: list[BomTarget],
) -> tuple[list[BomReadyMatch], list[InventoryLot]]:
    """
    Classify each inventory lot as BOM-ready or raw.

    BOM-ready: species matches AND all three dimensions within tolerance.
    Returns (bom_ready_matches, raw_lots).
    """
    bom_ready: list[BomReadyMatch] = []
    raw_lots: list[InventoryLot] = []

    for lot in inventory_lots:
        matched = False
        for target in bom_targets:
            if not _species_match(lot.species, target.species):
                continue
            if (
                _dim_in_range(lot.length_mm, target.length_mm, target.tolerance_pct) and
                _dim_in_range(lot.width_mm, target.width_mm, target.tolerance_pct) and
                _dim_in_range(lot.thickness_mm,
                              target.thickness_mm, target.tolerance_pct)
            ):
                # HT check: if target requires HT, lot must be HT
                if target.heat_treatment_required and not lot.heat_treated:
                    continue  # needs HT first — treat as raw
                avail_pieces = int(
                    lot.free_qty_cft / lot.vol_per_board_cft) if lot.vol_per_board_cft > 0 else 0
                bom_ready.append(BomReadyMatch(
                    lot=lot,
                    target=target,
                    available_qty=avail_pieces,
                    covers_qty=0,  # set during allocation
                ))
                matched = True
                break  # one match per lot is enough
        if not matched:
            raw_lots.append(lot)

    return bom_ready, raw_lots


# ── Operations derivation ──────────────────────────────────────────────────

def _derive_operations(
    lot: InventoryLot,
    target: BomTarget,
    kerf_mm: float = KERF_MM,
) -> tuple[list[str], float, float, int]:
    """
    Derive the ordered set of operations to convert a raw lot to a BOM target.
    Returns (operations, kerf_waste_cft_per_board, size_waste_cft_per_board, pieces_per_board).

    Operations (in order):
      HT          — heat treatment (if required and not already done)
      CUT_LENGTH  — cross-cut to target length
      CUT_WIDTH   — rip to target width
      CUT_THICKNESS — resaw to target thickness
      PLANE       — surface planing (always last, removes ~1mm per face)
    """
    ops = []
    kerf_waste_mm3 = 0.0
    plane_loss_mm = 1.0  # mm removed per face by planing

    # HT first
    if target.heat_treatment_required and not lot.heat_treated:
        ops.append("HT")

    # Determine cuts needed
    needs_length_cut = lot.length_mm > target.dim_max(target.length_mm)
    needs_width_cut = lot.width_mm > target.dim_max(target.width_mm)
    needs_thickness_cut = lot.thickness_mm > target.dim_max(
        target.thickness_mm)

    # How many pieces fit per board in each dimension
    pieces_along_length = max(
        1, int(lot.length_mm / (target.length_mm + kerf_mm)))
    pieces_along_width = max(
        1, int(lot.width_mm / (target.width_mm + kerf_mm)))
    pieces_along_thickness = max(
        1, int(lot.thickness_mm / (target.thickness_mm + kerf_mm)))
    pieces_per_board = pieces_along_length * \
        pieces_along_width * pieces_along_thickness

    # Kerf losses per board
    if needs_length_cut:
        ops.append("CUT_LENGTH")
        cuts_length = pieces_along_length - 1
        kerf_waste_mm3 += cuts_length * kerf_mm * lot.width_mm * lot.thickness_mm

    if needs_width_cut:
        ops.append("CUT_WIDTH")
        cuts_width = pieces_along_width - 1
        kerf_waste_mm3 += cuts_width * kerf_mm * target.length_mm * lot.thickness_mm

    if needs_thickness_cut:
        ops.append("CUT_THICKNESS")
        cuts_thickness = pieces_along_thickness - 1
        kerf_waste_mm3 += cuts_thickness * kerf_mm * target.length_mm * target.width_mm

    # Planing (always applied to smooth surfaces)
    ops.append("PLANE")
    # Planing removes ~1mm from each face (top + bottom = 2mm from thickness)
    plane_waste_mm3 = pieces_per_board * target.length_mm * \
        target.width_mm * (plane_loss_mm * 2)
    kerf_waste_mm3 += plane_waste_mm3

    # Size waste: leftover material after all cuts that doesn't fit another piece
    useful_vol_mm3 = pieces_per_board * target.vol_mm3
    total_board_vol_mm3 = lot.vol_per_board_mm3
    size_waste_mm3 = max(0, total_board_vol_mm3 -
                         useful_vol_mm3 - kerf_waste_mm3)

    return (
        ops,
        round(kerf_waste_mm3 / MM3_PER_CFT, 6),
        round(size_waste_mm3 / MM3_PER_CFT, 6),
        pieces_per_board,
    )


def _cft(l_mm: float, w_mm: float, t_mm: float, qty: int = 1) -> float:
    """CFT = ((L/304.8)*(W/304.8)*(T/304.8))*Qty"""
    return round(qty * (l_mm / 304.8) * (w_mm / 304.8) * (t_mm / 304.8), 4)


def _make_bom_target_from_piece(piece: dict) -> BomTarget:
    """Create a BomTarget from a processing lot output piece dict."""
    return BomTarget(
        piece_key=piece.get("piece_key", ""),
        material_name=piece.get("material_name", ""),
        species=piece.get("species", ""),
        length_mm=piece["length_mm"],
        width_mm=piece["width_mm"],
        thickness_mm=piece["thickness_mm"],
        total_qty=piece.get("qty", 1),
        heat_treatment_required=piece.get("heat_treatment_required", False),
    )


def build_detailed_steps(
    lot: InventoryLot,
    target: BomTarget,
    boards_to_use: int,
    kerf_mm: float = KERF_MM,
) -> list[dict]:
    """
    Build a detailed step-by-step processing plan like the spreadsheet.

    Each step has:
      - input plank dimensions + qty + input_cft
      - operation + num_cuts
      - output planks (each with dimensions, qty, cft, tag)
      - kerf_loss_cft, size_waste_cft
      - Invariant: input_cft == sum(output_cft) + kerf_loss_cft + size_waste_cft

    Returns list of step dicts with embedded output_pieces.
    """
    steps = []
    seq = 0

    # Current state: what planks we have at each stage
    # Start with the raw input planks
    current_l = lot.length_mm
    current_w = lot.width_mm
    current_t = lot.thickness_mm
    current_qty = boards_to_use
    ht_done = lot.heat_treated

    # ── Step: HEAT_TREAT ──
    if target.heat_treatment_required and not ht_done:
        seq += 1
        in_cft = _cft(current_l, current_w, current_t, current_qty)
        steps.append({
            "sequence": seq,
            "operation": "HT",
            "input_length_mm": current_l,
            "input_width_mm": current_w,
            "input_thickness_mm": current_t,
            "input_qty": current_qty,
            "input_cft": in_cft,
            "output_cft": in_cft,
            "num_cuts": 0,
            "kerf_loss_cft": 0.0,
            "size_waste_cft": 0.0,
            "kerf_mm": kerf_mm,
            "output_pieces": [{
                "length_mm": current_l,
                "width_mm": current_w,
                "thickness_mm": current_t,
                "qty": current_qty,
                "volume_cft": in_cft,
                "classification": "RAW",
                "tag": "Raw",
                "heat_treated": True,
            }],
        })
        ht_done = True

    # ── Step: CUT_LENGTH ──
    pieces_along_length = max(1, int(current_l / (target.length_mm + kerf_mm)))
    needs_length_cut = current_l > target.dim_max(target.length_mm)

    if needs_length_cut and pieces_along_length >= 1:
        seq += 1
        in_cft = _cft(current_l, current_w, current_t, current_qty)
        # one cut per piece (last piece is remainder)
        num_cuts = pieces_along_length

        # Primary output: target-length pieces
        primary_l = target.length_mm
        primary_qty = current_qty * pieces_along_length
        primary_cft = _cft(primary_l, current_w, current_t, primary_qty)

        # Remainder piece (offcut from length)
        remainder_l = current_l - \
            (pieces_along_length * target.length_mm) - \
            (pieces_along_length * kerf_mm)
        remainder_l = round(max(0, remainder_l), 1)

        # Kerf loss
        kerf_cft = _cft(kerf_mm, current_w, current_t,
                        current_qty * pieces_along_length)

        outputs = [{
            "length_mm": primary_l,
            "width_mm": current_w,
            "thickness_mm": current_t,
            "qty": primary_qty,
            "volume_cft": primary_cft,
            "classification": "RAW",
            "tag": "Raw",
            "heat_treated": ht_done,
        }]

        size_waste = 0.0
        if remainder_l > 5:  # meaningful remainder
            rem_cft = _cft(remainder_l, current_w, current_t, current_qty)
            outputs.append({
                "length_mm": remainder_l,
                "width_mm": current_w,
                "thickness_mm": current_t,
                "qty": current_qty,
                "volume_cft": rem_cft,
                "classification": "RAW",
                "tag": "Raw",
                "heat_treated": ht_done,
            })
        else:
            size_waste = round(in_cft - primary_cft - kerf_cft, 4)
            size_waste = max(0, size_waste)

        steps.append({
            "sequence": seq,
            "operation": "CUT_LENGTH",
            "input_length_mm": current_l,
            "input_width_mm": current_w,
            "input_thickness_mm": current_t,
            "input_qty": current_qty,
            "input_cft": in_cft,
            "output_cft": round(sum(o["volume_cft"] for o in outputs), 4),
            "num_cuts": num_cuts,
            "kerf_loss_cft": kerf_cft,
            "size_waste_cft": size_waste,
            "kerf_mm": kerf_mm,
            "output_pieces": outputs,
        })

        # Advance state: primary pieces continue
        current_l = primary_l
        current_qty = primary_qty

    # ── Step: CUT_WIDTH ──
    pieces_along_width = max(1, int(current_w / (target.width_mm + kerf_mm)))
    needs_width_cut = current_w > target.dim_max(target.width_mm)

    if needs_width_cut and pieces_along_width >= 1:
        seq += 1
        in_cft = _cft(current_l, current_w, current_t, current_qty)
        num_cuts = pieces_along_width  # cuts per input plank

        primary_w = target.width_mm
        primary_qty_out = current_qty * pieces_along_width
        primary_cft = _cft(current_l, primary_w, current_t, primary_qty_out)

        remainder_w = current_w - \
            (pieces_along_width * target.width_mm) - \
            (pieces_along_width * kerf_mm)
        remainder_w = round(max(0, remainder_w), 1)

        kerf_cft = _cft(current_l, kerf_mm, current_t,
                        current_qty * pieces_along_width)

        outputs = [{
            "length_mm": current_l,
            "width_mm": primary_w,
            "thickness_mm": current_t,
            "qty": primary_qty_out,
            "volume_cft": primary_cft,
            "classification": "RAW",
            "tag": "Raw",
            "heat_treated": ht_done,
        }]

        size_waste = 0.0
        if remainder_w > 5:
            rem_cft = _cft(current_l, remainder_w, current_t, current_qty)
            outputs.append({
                "length_mm": current_l,
                "width_mm": remainder_w,
                "thickness_mm": current_t,
                "qty": current_qty,
                "volume_cft": rem_cft,
                "classification": "RAW",
                "tag": "Raw",
                "heat_treated": ht_done,
            })
        else:
            size_waste = round(in_cft - primary_cft - kerf_cft, 4)
            size_waste = max(0, size_waste)

        steps.append({
            "sequence": seq,
            "operation": "CUT_WIDTH",
            "input_length_mm": current_l,
            "input_width_mm": current_w,
            "input_thickness_mm": current_t,
            "input_qty": current_qty,
            "input_cft": in_cft,
            "output_cft": round(sum(o["volume_cft"] for o in outputs), 4),
            "num_cuts": num_cuts,
            "kerf_loss_cft": kerf_cft,
            "size_waste_cft": size_waste,
            "kerf_mm": kerf_mm,
            "output_pieces": outputs,
        })

        current_w = primary_w
        current_qty = primary_qty_out

    # ── Step: CUT_THICKNESS ──
    pieces_along_thickness = max(
        1, int(current_t / (target.thickness_mm + kerf_mm)))
    needs_thickness_cut = current_t > target.dim_max(target.thickness_mm)

    if needs_thickness_cut and pieces_along_thickness >= 1:
        seq += 1
        in_cft = _cft(current_l, current_w, current_t, current_qty)
        num_cuts = pieces_along_thickness

        primary_t = target.thickness_mm
        primary_qty_out = current_qty * pieces_along_thickness
        primary_cft = _cft(current_l, current_w, primary_t, primary_qty_out)

        remainder_t = current_t - \
            (pieces_along_thickness * target.thickness_mm) - \
            (pieces_along_thickness * kerf_mm)
        remainder_t = round(max(0, remainder_t), 1)

        kerf_cft = _cft(current_l, current_w, kerf_mm,
                        current_qty * pieces_along_thickness)

        outputs = [{
            "length_mm": current_l,
            "width_mm": current_w,
            "thickness_mm": primary_t,
            "qty": primary_qty_out,
            "volume_cft": primary_cft,
            "classification": "BOM_SIZE",
            "tag": "BOM_SIZE",
            "heat_treated": ht_done,
        }]

        size_waste = 0.0
        if remainder_t > 5:
            rem_cft = _cft(current_l, current_w, remainder_t, current_qty)
            outputs.append({
                "length_mm": current_l,
                "width_mm": current_w,
                "thickness_mm": remainder_t,
                "qty": current_qty,
                "volume_cft": rem_cft,
                "classification": "SCRAP",
                "tag": "SCRAP",
                "heat_treated": ht_done,
            })
        else:
            size_waste = round(in_cft - primary_cft - kerf_cft, 4)
            size_waste = max(0, size_waste)

        steps.append({
            "sequence": seq,
            "operation": "CUT_THICKNESS",
            "input_length_mm": current_l,
            "input_width_mm": current_w,
            "input_thickness_mm": current_t,
            "input_qty": current_qty,
            "input_cft": in_cft,
            "output_cft": round(sum(o["volume_cft"] for o in outputs), 4),
            "num_cuts": num_cuts,
            "kerf_loss_cft": kerf_cft,
            "size_waste_cft": size_waste,
            "kerf_mm": kerf_mm,
            "output_pieces": outputs,
        })

        current_t = primary_t
        current_qty = primary_qty_out

    # ── Step: PLANE ──
    plane_loss_mm = 1.0
    seq += 1
    in_cft = _cft(current_l, current_w, current_t, current_qty)
    planed_t = max(current_t - 2 * plane_loss_mm, current_t * 0.95)
    out_cft = _cft(current_l, current_w, planed_t, current_qty)
    plane_waste = round(in_cft - out_cft, 4)

    steps.append({
        "sequence": seq,
        "operation": "PLANE",
        "input_length_mm": current_l,
        "input_width_mm": current_w,
        "input_thickness_mm": current_t,
        "input_qty": current_qty,
        "input_cft": in_cft,
        "output_cft": out_cft,
        "num_cuts": 0,
        "kerf_loss_cft": plane_waste,
        "size_waste_cft": 0.0,
        "kerf_mm": kerf_mm,
        "output_pieces": [{
            "length_mm": current_l,
            "width_mm": current_w,
            "thickness_mm": round(planed_t, 1),
            "qty": current_qty,
            "volume_cft": out_cft,
            "classification": "BOM_SIZE",
            "tag": "BOM_SIZE",
            "heat_treated": ht_done,
        }],
    })

    return steps


# ── Scenario generation ────────────────────────────────────────────────────

def _allocate_bom_ready(
    bom_ready: list[BomReadyMatch],
    demand: dict[str, int],
) -> tuple[list[BomReadyMatch], dict[str, int]]:
    """Allocate BOM-ready stock against demand. Returns allocations and remaining demand."""
    remaining = dict(demand)
    allocations = []

    for match in bom_ready:
        key = match.target.piece_key
        if key not in remaining or remaining[key] <= 0:
            continue
        to_cover = min(match.available_qty, remaining[key])
        if to_cover > 0:
            alloc = BomReadyMatch(
                lot=match.lot,
                target=match.target,
                available_qty=match.available_qty,
                covers_qty=to_cover,
            )
            allocations.append(alloc)
            remaining[key] -= to_cover
            if remaining[key] <= 0:
                del remaining[key]

    return allocations, remaining


def _plan_raw_processing(
    raw_lots: list[InventoryLot],
    remaining_demand: dict[str, int],
    bom_targets: list[BomTarget],
    kerf_mm: float,
    strategy: str,  # "min_ops" | "min_waste" | "balanced"
) -> tuple[list[ProcessingLot], dict[str, int], dict[str, int]]:
    """
    Plan which raw lots to process and how, to cover remaining demand.

    strategy:
      min_ops   — prefer lots that need fewest operations (already close to target size)
      min_waste — prefer lots that yield highest pieces_per_board (least size waste)
      balanced  — balance between ops count and waste

    Returns (processing_lots, demand_covered, demand_still_remaining).
    """
    targets_by_key = {t.piece_key: t for t in bom_targets}
    remaining = dict(remaining_demand)
    covered: dict[str, int] = {}
    processing_lots: list[ProcessingLot] = []

    # For each remaining demand item, find best raw lot
    for piece_key, qty_needed in list(remaining.items()):
        if qty_needed <= 0:
            continue
        target = targets_by_key.get(piece_key)
        if not target:
            continue

        # Find compatible raw lots (species match, dimensions >= target)
        compatible = []
        for lot in raw_lots:
            if not _species_match(lot.species, target.species):
                continue
            # Lot must be at least as large as target in all dimensions
            if (lot.length_mm < target.dim_min(target.length_mm) or
                    lot.width_mm < target.dim_min(target.width_mm) or
                    lot.thickness_mm < target.dim_min(target.thickness_mm)):
                continue
            ops, kerf_cft, size_cft, pcs_per_board = _derive_operations(
                lot, target, kerf_mm)
            score = _score_lot(ops, kerf_cft, size_cft,
                               pcs_per_board, strategy)
            compatible.append(
                (lot, ops, kerf_cft, size_cft, pcs_per_board, score))

        if not compatible:
            continue  # no raw stock can produce this — procurement needed

        # Sort by score (lower = better)
        compatible.sort(key=lambda x: x[5])

        qty_still_needed = qty_needed
        for lot, ops, kerf_cft, size_cft, pcs_per_board, _ in compatible:
            if qty_still_needed <= 0:
                break
            if lot.free_qty_cft <= 0:
                continue

            boards_available = lot.estimated_boards
            boards_needed = math.ceil(qty_still_needed / max(pcs_per_board, 1))
            boards_to_use = min(boards_available, boards_needed)
            qty_produced = boards_to_use * pcs_per_board

            useful_cft = qty_produced * target.vol_mm3 / MM3_PER_CFT
            total_kerf = kerf_cft * boards_to_use
            total_size_waste = size_cft * boards_to_use
            qty_cft = boards_to_use * lot.vol_per_board_cft

            processing_lots.append(ProcessingLot(
                lot=lot,
                qty_cft_to_use=round(qty_cft, 4),
                boards_to_use=boards_to_use,
                operations=ops,
                output_pieces=[{
                    "piece_key": piece_key,
                    "material_name": target.material_name,
                    "length_mm": target.length_mm,
                    "width_mm": target.width_mm,
                    "thickness_mm": target.thickness_mm,
                    "qty": qty_produced,
                    "heat_treatment_required": target.heat_treatment_required,
                }],
                kerf_waste_cft=round(total_kerf, 4),
                size_waste_cft=round(total_size_waste, 4),
                useful_cft=round(useful_cft, 4),
            ))

            # Reduce available qty on the lot (mutate for this scenario)
            lot.free_qty_cft = max(0, lot.free_qty_cft - qty_cft)

            qty_still_needed -= qty_produced
            covered[piece_key] = covered.get(
                piece_key, 0) + min(qty_produced, qty_needed)

        remaining[piece_key] = max(0, qty_still_needed)

    return processing_lots, covered, {k: v for k, v in remaining.items() if v > 0}


def _score_lot(ops: list[str], kerf_cft: float, size_cft: float, pcs_per_board: int, strategy: str) -> float:
    """Lower score = better for the given strategy."""
    op_count = len(ops)
    waste = kerf_cft + size_cft
    if strategy == "min_ops":
        return op_count * 10 + waste
    elif strategy == "min_waste":
        return waste * 10 + op_count
    else:  # balanced
        return op_count * 5 + waste * 5


def _compute_metrics(
    bom_allocations: list[BomReadyMatch],
    processing_lots: list[ProcessingLot],
) -> tuple[float, float, float, float, float, float, int]:
    """Returns (total_input_cft, useful_cft, kerf_cft, size_cft, kerf_pct, size_pct, total_ops)."""
    # BOM-ready: no waste, no operations
    bom_ready_cft = sum(
        m.covers_qty * m.lot.vol_per_board_cft for m in bom_allocations
    )
    # Raw processing
    raw_input_cft = sum(p.qty_cft_to_use for p in processing_lots)
    kerf_cft = sum(p.kerf_waste_cft for p in processing_lots)
    size_cft = sum(p.size_waste_cft for p in processing_lots)
    useful_cft = sum(p.useful_cft for p in processing_lots) + bom_ready_cft
    total_input = bom_ready_cft + raw_input_cft

    kerf_pct = round(kerf_cft / total_input * 100, 2) if total_input else 0
    size_pct = round(size_cft / total_input * 100, 2) if total_input else 0

    # Count unique operations across all lots
    all_ops = set()
    for p in processing_lots:
        all_ops.update(p.operations)
    total_ops = len(all_ops)

    return total_input, useful_cft, kerf_cft, size_cft, kerf_pct, size_pct, total_ops


# ── Main entry point ───────────────────────────────────────────────────────

def generate_scenarios(
    bom_targets: list[BomTarget],
    inventory_lots: list[InventoryLot],
    kerf_mm: float = KERF_MM,
) -> list[CuttingScenario]:
    """
    Generate 3 cutting scenarios for the given demand and inventory.
    Returns scenarios sorted by recommendation (recommended first).
    """
    if not bom_targets:
        return []

    # Build demand dict
    demand = {t.piece_key: t.total_qty for t in bom_targets}

    # Classify inventory
    bom_ready_matches, raw_lots = classify_inventory_against_bom(
        inventory_lots, bom_targets)

    scenarios = []
    strategies = [
        ("min_ops", "Min Operations",
         "Minimises the number of processing steps. Best when labour is the bottleneck."),
        ("min_waste", "Min Waste",
         "Minimises CFT wastage (kerf + size). Best when raw material is expensive or scarce."),
        ("balanced", "Balanced",
         "Balances operations and waste. Recommended for most situations."),
    ]

    for strategy_id, label, description in strategies:
        # Deep-copy raw lots so each scenario gets its own allocation
        import copy
        raw_copy = copy.deepcopy(raw_lots)

        # Step 1: allocate BOM-ready stock
        bom_allocs, remaining = _allocate_bom_ready(bom_ready_matches, demand)

        # Step 2: plan raw processing for remaining demand
        proc_lots, covered, still_remaining = _plan_raw_processing(
            raw_copy, remaining, bom_targets, kerf_mm, strategy_id
        )

        # Step 3: compute metrics
        total_input, useful_cft, kerf_cft, size_cft, kerf_pct, size_pct, total_ops = _compute_metrics(
            bom_allocs, proc_lots
        )

        # Step 4: procurement needed for anything still uncovered
        procurement = []
        for piece_key, qty in still_remaining.items():
            target = next(
                (t for t in bom_targets if t.piece_key == piece_key), None)
            if target:
                procurement.append({
                    "piece_key": piece_key,
                    "material_name": target.material_name,
                    "qty_pieces": qty,
                    "approx_cft": round(qty * target.vol_mm3 / MM3_PER_CFT, 4),
                    "reason": "Insufficient raw stock",
                })

        scenario = CuttingScenario(
            scenario_id=strategy_id,
            label=label,
            description=description,
            bom_ready_allocations=bom_allocs,
            processing_lots=proc_lots,
            demand_covered={
                **{k: demand[k] - v for k, v in still_remaining.items()}, **covered},
            demand_remaining=still_remaining,
            total_input_cft=round(total_input, 4),
            total_useful_cft=round(useful_cft, 4),
            kerf_waste_cft=round(kerf_cft, 4),
            size_waste_cft=round(size_cft, 4),
            kerf_waste_pct=kerf_pct,
            size_waste_pct=size_pct,
            total_waste_pct=round(kerf_pct + size_pct, 2),
            total_operations=total_ops,
            procurement_needed=procurement,
        )
        scenarios.append(scenario)

    # Mark recommended: balanced is default, but if waste > 30% recommend min_waste
    balanced = next(s for s in scenarios if s.scenario_id == "balanced")
    min_waste = next(s for s in scenarios if s.scenario_id == "min_waste")
    if balanced.total_waste_pct > 30 and min_waste.total_waste_pct < balanced.total_waste_pct * 0.8:
        min_waste.recommended = True
    else:
        balanced.recommended = True

    # Sort: recommended first
    scenarios.sort(key=lambda s: (not s.recommended, s.total_waste_pct))
    return scenarios


def scenario_to_dict(s: CuttingScenario) -> dict:
    """Serialise a scenario to a JSON-safe dict."""
    return {
        "scenario_id": s.scenario_id,
        "label": s.label,
        "description": s.description,
        "recommended": s.recommended,
        "summary": {
            "total_input_cft": s.total_input_cft,
            "total_useful_cft": s.total_useful_cft,
            "kerf_waste_cft": s.kerf_waste_cft,
            "kerf_waste_pct": s.kerf_waste_pct,
            "size_waste_cft": s.size_waste_cft,
            "size_waste_pct": s.size_waste_pct,
            "total_waste_pct": s.total_waste_pct,
            "total_operations": s.total_operations,
            "procurement_items": len(s.procurement_needed),
        },
        "bom_ready_stock": [
            {
                "inventory_id": m.lot.inventory_id,
                "material_name": m.lot.material_name,
                "dimensions_mm": f"{m.lot.length_mm}×{m.lot.width_mm}×{m.lot.thickness_mm}",
                "heat_treated": m.lot.heat_treated,
                "covers_piece": m.target.piece_key,
                "qty_allocated": m.covers_qty,
                "cft_allocated": round(m.covers_qty * m.lot.vol_per_board_cft, 4),
                "operations": [],
                "note": "Already BOM-ready — no processing needed",
            }
            for m in s.bom_ready_allocations
        ],
        "processing_plan": [
            {
                "inventory_id": p.lot.inventory_id,
                "material_id": p.lot.material_id,
                "material_name": p.lot.material_name,
                "dimensions_mm": f"{p.lot.length_mm}×{p.lot.width_mm}×{p.lot.thickness_mm}",
                "length_mm": p.lot.length_mm,
                "width_mm": p.lot.width_mm,
                "thickness_mm": p.lot.thickness_mm,
                "heat_treated": p.lot.heat_treated,
                "qty_cft_to_pick": p.qty_cft_to_use,
                "qty_boards": p.boards_to_use,
                "operations": p.operations,
                "output_pieces": [
                    {
                        **piece,
                        "classification": "BOM_SIZE",
                        "volume_cft": round(
                            piece["qty"] * piece["length_mm"] * piece["width_mm"] *
                            piece["thickness_mm"] / MM3_PER_CFT, 4
                        ),
                    }
                    for piece in p.output_pieces
                ],
                "detailed_steps": build_detailed_steps(
                    p.lot,
                    _make_bom_target_from_piece(
                        p.output_pieces[0]) if p.output_pieces else None,
                    p.boards_to_use,
                    KERF_MM,
                ) if p.output_pieces else [],
                "steps": [
                    {
                        "operation": op,
                        "sequence": idx + 1,
                        "kerf_loss_cft": round(p.kerf_waste_cft / max(len(p.operations), 1), 4),
                        "size_waste_cft": round(p.size_waste_cft / max(len(p.operations), 1), 4) if op == p.operations[-1] else 0,
                    }
                    for idx, op in enumerate(p.operations)
                ],
                "kerf_waste_cft": p.kerf_waste_cft,
                "size_waste_cft": p.size_waste_cft,
                "useful_cft": p.useful_cft,
                "waste_pct": round(
                    (p.kerf_waste_cft + p.size_waste_cft) /
                    p.qty_cft_to_use * 100, 2
                ) if p.qty_cft_to_use else 0,
            }
            for p in s.processing_lots
        ],
        "demand_coverage": {
            "covered": s.demand_covered,
            "remaining": s.demand_remaining,
        },
        "procurement_needed": s.procurement_needed,
    }
