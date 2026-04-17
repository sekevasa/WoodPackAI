"""
Pricing Engine — pure function, no DB calls.
Computes cost price from BOM items + pricing config + species costs.

Material cost per CFT is sourced from Species master (cost_per_unit_nt / cost_per_unit_ht).
"""
from typing import Any


class MissingCostConfigError(Exception):
    def __init__(self, missing_pairs: list[tuple[str, str]]):
        self.missing_pairs = missing_pairs
        super().__init__(f"Missing species cost for: {missing_pairs}")


def compute(bom_items: list[dict], pricing_config: dict, species_costs: list[dict]) -> dict:
    """
    bom_items: list of dicts with keys:
        material_id, material_name, quantity, unit,
        req_length_mm, req_width_mm, req_thickness_mm,
        wood_code, ht_nt, material_type, cost_per_unit (for HARDWARE)

    pricing_config: dict with delivery_charge, handling_charge, overhead_rs, profit_pct

    species_costs: list of dicts with wood_code, cost_per_unit_nt, cost_per_unit_ht

    Returns breakdown dict with final_price and line items.
    """
    # Build lookup: wood_code -> {NT: cost, HT: cost}
    cost_map: dict[str, dict] = {}
    for s in species_costs:
        cost_map[s["wood_code"]] = {
            "NT": s.get("cost_per_unit_nt", 0.0),
            "HT": s.get("cost_per_unit_ht", 0.0),
        }

    # Check for missing species configs (only for TIMBER items with a wood_code)
    missing = []
    for item in bom_items:
        mat_type = (item.get("material_type") or "").upper()
        if mat_type != "TIMBER":
            continue  # non-timber uses cost_per_unit directly
        wc = item.get("wood_code", "")
        if wc and wc not in cost_map:
            missing.append((wc, item.get("ht_nt", "NT")))
    if missing:
        raise MissingCostConfigError(list(set(missing)))

    lines = []
    total_material_cost = 0.0

    for item in bom_items:
        qty = item.get("quantity", 0)
        mat_type = (item.get("material_type") or "").upper()

        if mat_type in ("HARDWARE", "CONSUMABLE"):
            # Count-based: cost = qty × cost_per_unit from Materials master
            cost_per_unit = item.get("cost_per_unit", 0.0) or 0.0
            mat_cost = qty * cost_per_unit
            total_material_cost += mat_cost
            lines.append({
                "material_id": item.get("material_id"),
                "material_name": item.get("material_name", ""),
                "quantity": qty,
                "cft": 0.0,
                "cost_per_cft": round(cost_per_unit, 2),
                "material_cost": round(mat_cost, 2),
                "line_total": round(mat_cost, 2),
            })
        elif mat_type == "PLYWOOD":
            # SQFT-based: cost = (L×W / 92,900) × qty × cost_per_unit
            l = item.get("req_length_mm") or 0
            w = item.get("req_width_mm") or 0
            sqft = (l * w) / 92_900 * qty if (l and w) else 0.0
            cost_per_unit = item.get("cost_per_unit", 0.0) or 0.0
            mat_cost = sqft * cost_per_unit
            total_material_cost += mat_cost
            lines.append({
                "material_id": item.get("material_id"),
                "material_name": item.get("material_name", ""),
                "quantity": qty,
                "cft": round(sqft, 6),  # reused as sqft for display
                "cost_per_cft": round(cost_per_unit, 2),
                "material_cost": round(mat_cost, 2),
                "line_total": round(mat_cost, 2),
            })
        else:
            # TIMBER (and fallback): CFT-based, cost from Species
            l = item.get("req_length_mm") or 0
            w = item.get("req_width_mm") or 0
            t = item.get("req_thickness_mm") or 0
            # CFT = L(mm) × W(mm) × T(mm) / 304.8³
            cft = (l * w * t) / (304.8 ** 3) * qty if (l and w and t) else 0.0

            wc = item.get("wood_code", "")
            ht_nt = item.get("ht_nt", "NT")
            cost_per_cft = 0.0
            if wc and wc in cost_map:
                cost_per_cft = cost_map[wc].get(ht_nt, 0.0)

            mat_cost = cft * cost_per_cft
            total_material_cost += mat_cost
            lines.append({
                "material_id": item.get("material_id"),
                "material_name": item.get("material_name", ""),
                "quantity": qty,
                "cft": round(cft, 6),
                "cost_per_cft": round(cost_per_cft, 2),
                "material_cost": round(mat_cost, 2),
                "line_total": round(mat_cost, 2),
            })

    delivery = pricing_config.get("delivery_charge", 0.0)
    handling = pricing_config.get("handling_charge", 0.0)
    overhead_rs = pricing_config.get("overhead_rs", 0.0)
    profit_pct = pricing_config.get("profit_pct", 0.0)

    subtotal = total_material_cost + overhead_rs + delivery + handling
    final_price = subtotal * (1 + profit_pct / 100)

    return {
        "final_price": round(final_price, 2),
        "subtotal": round(subtotal, 2),
        "material_cost": round(total_material_cost, 2),
        "overhead_cost": round(overhead_rs, 2),
        "delivery_charge": round(delivery, 2),
        "handling_charge": round(handling, 2),
        "overhead_rs": overhead_rs,
        "profit_pct": profit_pct,
        "lines": lines,
    }
