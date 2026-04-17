"""
Production Scheduler

Schedules multiple production jobs sequentially, respecting:
  - Shift: 09:00–18:00, Mon–Sat  (configurable via settings)
  - Machine capacity: hours/day per machine type
  - Worker capacity: (count × hours/day) per role
  - Seasoning: calendar-day blocks (not labor hours)
  - Concurrent jobs share the same resource pool

The scheduler works in "daily buckets":
  For each working day, it allocates available machine/worker hours
  across all pending operations (FIFO within a job, jobs ordered by
  priority / start date).  An operation is complete when its total
  required hours are consumed.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Optional


def _settings():
    from app.core.config import settings
    return settings


def _shift_hours() -> float:
    s = _settings()
    return float(s.SHIFT_END_HOUR - s.SHIFT_START_HOUR)


def _work_days_per_week() -> int:
    return _settings().WORK_DAYS_PER_WEEK


# ── Helpers ────────────────────────────────────────────────────────────────

def is_working_day(d: date) -> bool:
    return d.weekday() < _work_days_per_week()


def next_working_day(d: date) -> date:
    d = d + timedelta(days=1)
    while not is_working_day(d):
        d += timedelta(days=1)
    return d


def add_working_days(start: date, n: int) -> date:
    """Return the date that is n working days after start."""
    current = start
    added = 0
    while added < n:
        current += timedelta(days=1)
        if is_working_day(current):
            added += 1
    return current


def add_calendar_days(start: date, n: int) -> date:
    return start + timedelta(days=n)


# ── Data classes ───────────────────────────────────────────────────────────

@dataclass
class OperationSpec:
    sequence: int
    operation_name: str
    operation_type: str
    machine_type: Optional[str]
    worker_role: Optional[str]
    time_per_unit_hours: float
    is_seasoning: bool = False
    seasoning_days: int = 0


@dataclass
class JobRequest:
    job_id: str
    bom_id: str
    product_id: str
    quantity: int
    operations: list[OperationSpec]
    priority: int = 0           # lower = higher priority
    earliest_start: Optional[date] = None


@dataclass
class ScheduledStep:
    sequence: int
    operation_name: str
    operation_type: str
    start_date: str
    end_date: str
    duration_days: int
    total_hours: float
    machine_type: Optional[str]
    worker_role: Optional[str]
    is_seasoning: bool
    note: str = ""


@dataclass
class JobSchedule:
    job_id: str
    bom_id: str
    product_id: str
    quantity: int
    planned_start: str
    planned_end: str
    total_calendar_days: int
    steps: list[ScheduledStep]


# ── Scheduler ──────────────────────────────────────────────────────────────

def schedule_jobs(
    jobs: list[JobRequest],
    machine_capacity: dict[str, float],   # {machine_type: hours/day}
    # {role_name: total hours/day (count × hrs)}
    worker_capacity: dict[str, float],
    start_date: date,
) -> list[JobSchedule]:
    """
    Schedule a list of jobs sharing the same resource pool.
    Returns one JobSchedule per job.
    """
    results: list[JobSchedule] = []

    # Sort jobs by priority then earliest_start
    jobs = sorted(jobs, key=lambda j: (
        j.priority, j.earliest_start or start_date))

    # Resource pool: remaining hours per day (rebuilt each day)
    # We simulate day-by-day allocation.
    # For simplicity (and correctness for sequential BOM operations),
    # each job's operations run sequentially; jobs themselves can overlap
    # on different machines/workers.

    # Track per-job "current date" (when the job's next op can start)
    job_cursors: dict[str, date] = {
        j.job_id: max(j.earliest_start or start_date, start_date)
        for j in jobs
    }

    # Global resource usage per day: {date: {resource_key: hours_used}}
    resource_usage: dict[date, dict[str, float]] = {}

    def _avail(d: date, key: str, capacity: float) -> float:
        return capacity - resource_usage.get(d, {}).get(key, 0.0)

    def _consume(d: date, key: str, hours: float):
        resource_usage.setdefault(d, {})
        resource_usage[d][key] = resource_usage[d].get(key, 0.0) + hours

    for job in jobs:
        ops = sorted(job.operations, key=lambda o: o.sequence)
        current = job_cursors[job.job_id]
        # Advance to a working day
        while not is_working_day(current):
            current += timedelta(days=1)

        job_start = current
        steps: list[ScheduledStep] = []

        for op in ops:
            total_hours = op.time_per_unit_hours * job.quantity

            if op.is_seasoning:
                # Seasoning: calendar days, no resource consumption
                end = add_calendar_days(current, op.seasoning_days)
                steps.append(ScheduledStep(
                    sequence=op.sequence,
                    operation_name=op.operation_name,
                    operation_type=op.operation_type,
                    start_date=str(current),
                    end_date=str(end),
                    duration_days=op.seasoning_days,
                    total_hours=0.0,
                    machine_type=None,
                    worker_role=None,
                    is_seasoning=True,
                    note=f"Seasoning: {op.seasoning_days} calendar days",
                ))
                current = end
                # Advance to next working day after seasoning
                while not is_working_day(current):
                    current += timedelta(days=1)
                continue

            # Determine daily capacity for this operation
            sh = _shift_hours()
            machine_cap = machine_capacity.get(
                op.machine_type, sh) if op.machine_type else sh
            worker_cap = worker_capacity.get(
                op.worker_role, sh) if op.worker_role else sh
            daily_cap = min(machine_cap, worker_cap)
            if daily_cap <= 0:
                daily_cap = sh

            op_start = current
            hours_remaining = total_hours

            # Allocate hours day by day
            while hours_remaining > 0:
                if not is_working_day(current):
                    current += timedelta(days=1)
                    continue

                # Available capacity on this day for this resource
                m_avail = _avail(
                    current, f"machine:{op.machine_type}", machine_cap) if op.machine_type else daily_cap
                w_avail = _avail(
                    current, f"worker:{op.worker_role}", worker_cap) if op.worker_role else daily_cap
                day_avail = min(m_avail, w_avail, daily_cap)

                if day_avail <= 0:
                    # Resource fully booked today — move to next day
                    current += timedelta(days=1)
                    continue

                hours_today = min(hours_remaining, day_avail)
                if op.machine_type:
                    _consume(
                        current, f"machine:{op.machine_type}", hours_today)
                if op.worker_role:
                    _consume(current, f"worker:{op.worker_role}", hours_today)
                hours_remaining -= hours_today

                if hours_remaining > 0:
                    current += timedelta(days=1)

            op_end = current
            duration_days = max(1, (op_end - op_start).days + 1)

            steps.append(ScheduledStep(
                sequence=op.sequence,
                operation_name=op.operation_name,
                operation_type=op.operation_type,
                start_date=str(op_start),
                end_date=str(op_end),
                duration_days=duration_days,
                total_hours=round(total_hours, 2),
                machine_type=op.machine_type,
                worker_role=op.worker_role,
                is_seasoning=False,
            ))
            # Next op starts the next working day
            current = next_working_day(
                op_end) if op_end != op_start else op_end

        job_end = current
        results.append(JobSchedule(
            job_id=job.job_id,
            bom_id=job.bom_id,
            product_id=job.product_id,
            quantity=job.quantity,
            planned_start=str(job_start),
            planned_end=str(job_end),
            total_calendar_days=(job_end - job_start).days,
            steps=steps,
        ))

    return results


# ── Single-job convenience wrapper (used by production_agent) ──────────────

def schedule_operations(
    operations: list[dict],
    quantity: int,
    machine_capacity: dict[str, float],
    worker_capacity: dict[str, float],
    start_date: date,
    seasoning_batches: list[dict] = None,
) -> dict:
    """
    Convenience wrapper: schedule a single job's operations.
    operations: list of BOM operation dicts from DB.
    Returns a dict compatible with the existing orchestrator output format.
    """
    op_specs = [
        OperationSpec(
            sequence=op["sequence"],
            operation_name=op["operation_name"],
            operation_type=op["operation_type"],
            machine_type=op.get("machine_type_required") or None,
            worker_role=op.get("worker_role_required") or None,
            time_per_unit_hours=float(op.get("time_per_unit_hours", 0)),
            is_seasoning=bool(op.get("is_seasoning", False)),
            seasoning_days=int(op.get("seasoning_days") or 0),
        )
        for op in operations
    ]

    job = JobRequest(
        job_id="single",
        bom_id="",
        product_id="",
        quantity=quantity,
        operations=op_specs,
        earliest_start=start_date,
    )

    schedules = schedule_jobs(
        jobs=[job],
        machine_capacity=machine_capacity,
        worker_capacity=worker_capacity,
        start_date=start_date,
    )

    if not schedules:
        return {
            "planned_start": str(start_date),
            "planned_end": str(start_date),
            "total_calendar_days": 0,
            "operations": [],
        }

    s = schedules[0]
    return {
        "planned_start": s.planned_start,
        "planned_end": s.planned_end,
        "total_calendar_days": s.total_calendar_days,
        "operations": [
            {
                "sequence": step.sequence,
                "operation_name": step.operation_name,
                "operation_type": step.operation_type,
                "start_date": step.start_date,
                "end_date": step.end_date,
                "duration_days": step.duration_days,
                "total_hours": step.total_hours,
                "machine_type": step.machine_type,
                "worker_role": step.worker_role,
                "is_seasoning": step.is_seasoning,
                "note": step.note,
            }
            for step in s.steps
        ],
    }
