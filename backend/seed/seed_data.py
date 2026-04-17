"""
Seed all dummy data into a running WoodPack AI backend.

Usage:
    python seed/seed_data.py [--base-url http://localhost:8000/api]

Requires the dummy Excel files to exist in seed/data/ (run generate_dummy_data.py first).
Uses the dev-token endpoint — DEBUG=true must be set in .env.
"""
import sys
import os
import argparse
import requests

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")


def get_token(base: str) -> str:
    r = requests.post(f"{base}/auth/dev-token")
    r.raise_for_status()
    return r.json()["access_token"]


def upload(base: str, token: str, endpoint: str, filename: str, label: str):
    path = os.path.join(DATA_DIR, filename)
    if not os.path.exists(path):
        print(f"  ✗ {label}: file not found ({path})")
        return
    with open(path, "rb") as f:
        r = requests.post(
            f"{base}/imports/excel/{endpoint}",
            files={"file": (
                filename, f, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            headers={"Authorization": f"Bearer {token}"},
        )
    if r.ok:
        print(f"  ✓ {label}: {r.json()}")
    else:
        print(f"  ✗ {label}: {r.status_code} — {r.text[:200]}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:8000/api")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")

    print(f"Connecting to {base} ...")
    try:
        token = get_token(base)
        print("  ✓ Got dev token\n")
    except Exception as e:
        print(f"  ✗ Could not get dev token: {e}")
        print("  Make sure DEBUG=true in .env and the backend is running.")
        sys.exit(1)

    # Order matters: materials before supplier-materials, products before BOMs,
    # materials before inventory
    steps = [
        ("customers",           "customers.xlsx",          "Customers"),
        ("suppliers",           "suppliers.xlsx",          "Suppliers"),
        ("materials",           "materials.xlsx",          "Materials"),
        ("supplier-materials",  "supplier_materials.xlsx",
         "Supplier-Material Mappings"),
        ("machines",            "machines.xlsx",           "Machines"),
        ("worker-roles",        "worker_roles.xlsx",       "Worker Roles"),
        ("products",            "products.xlsx",           "Products"),
        ("boms",                "boms.xlsx",
         "BOMs + Items + Operations"),
        ("inventory",           "inventory.xlsx",          "Inventory Snapshot"),
    ]

    for endpoint, filename, label in steps:
        upload(base, token, endpoint, filename, label)

    print("\nDone. Refresh the dashboard to see data.")


if __name__ == "__main__":
    main()
