"""
Pricing service: formula-based quote calculation.
Formula: (material_cost) + (labor_cost) + overhead + margin
"""


def calculate_quote(
    # [{material_name, quantity, unit, cost_per_unit}]
    bom_items: list[dict],
    # [{operation_name, time_per_unit_hours, worker_role}]
    operations: list[dict],
    worker_rates: dict,          # {role_name: cost_per_hour}
    quantity: int,
    overhead_pct: float = 15.0,
    margin_pct: float = 20.0,
) -> dict:
    """
    Returns itemized quote breakdown.
    """
    # Material cost
    material_breakdown = []
    total_material = 0.0
    for item in bom_items:
        line_cost = item["quantity"] * quantity * item.get("cost_per_unit", 0)
        material_breakdown.append({
            "material": item["material_name"],
            "quantity": item["quantity"] * quantity,
            "unit": item["unit"],
            "unit_cost": item.get("cost_per_unit", 0),
            "line_cost": round(line_cost, 2),
        })
        total_material += line_cost

    # Labor cost
    labor_breakdown = []
    total_labor = 0.0
    for op in operations:
        if op.get("is_seasoning"):
            continue
        role = op.get("worker_role_required", "")
        rate = worker_rates.get(role, 0)
        hours = op.get("time_per_unit_hours", 0) * quantity
        line_cost = hours * rate
        labor_breakdown.append({
            "operation": op["operation_name"],
            "hours": round(hours, 2),
            "rate_per_hour": rate,
            "line_cost": round(line_cost, 2),
        })
        total_labor += line_cost

    subtotal = total_material + total_labor
    overhead = round(subtotal * overhead_pct / 100, 2)
    margin = round((subtotal + overhead) * margin_pct / 100, 2)
    total = round(subtotal + overhead + margin, 2)
    unit_price = round(total / quantity, 2) if quantity > 0 else 0

    return {
        "quantity": quantity,
        "material_cost": round(total_material, 2),
        "labor_cost": round(total_labor, 2),
        "subtotal": round(subtotal, 2),
        "overhead_pct": overhead_pct,
        "overhead_cost": overhead,
        "margin_pct": margin_pct,
        "margin_amount": margin,
        "total_price": total,
        "unit_price": unit_price,
        "material_breakdown": material_breakdown,
        "labor_breakdown": labor_breakdown,
    }
