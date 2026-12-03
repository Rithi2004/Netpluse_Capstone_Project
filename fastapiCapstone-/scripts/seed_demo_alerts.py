import argparse
from datetime import datetime, timedelta, timezone
import sys
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

if __package__ in (None, ""):
	sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app.db.models  # noqa: F401
from app.db.database import SessionLocal
from app.db.models import AlertRow, DeviceRow


DEMO_ALERTS = (
	("Cisco-Core-Router-01", "DEMO-H7-A01: Router uplink degraded.", 2),
	("Cisco-Core-Router-01", "DEMO-H7-A02: Router uplink recovered.", 1),
	("Backup-Server-03", "DEMO-H7-A03: Backup probe missed.", 0),
)
DEMO_ALERT_MESSAGES = tuple(message for _, message, _ in DEMO_ALERTS)


def seed_demo_alerts(session: Session) -> tuple[int, int]:
	device_ids: dict[str, str] = {}
	for device_name in {name for name, _, _ in DEMO_ALERTS}:
		device_id = session.scalar(
			select(DeviceRow.device_id)
			.where(DeviceRow.name == device_name)
			.order_by(DeviceRow.device_id)
			.limit(1)
		)
		if device_id is not None:
			device_ids[device_name] = device_id

	missing_devices = sorted({name for name, _, _ in DEMO_ALERTS} - device_ids.keys())
	if missing_devices:
		raise ValueError(f"Required demo devices not found: {', '.join(missing_devices)}")

	existing_messages = set(
		session.scalars(
			select(AlertRow.message).where(AlertRow.message.in_(DEMO_ALERT_MESSAGES))
		).all()
	)
	now = datetime.now(timezone.utc)
	inserted = 0
	skipped = 0
	for device_name, message, minutes_ago in DEMO_ALERTS:
		if message in existing_messages:
			skipped += 1
			continue

		session.add(
			AlertRow(
				device_id=device_ids[device_name],
				message=message,
				timestamp=now - timedelta(minutes=minutes_ago),
			)
		)
		inserted += 1

	session.flush()
	return inserted, skipped


def cleanup_demo_alerts(session: Session) -> int:
	result = session.execute(
		delete(AlertRow).where(AlertRow.message.in_(DEMO_ALERT_MESSAGES))
	)
	session.flush()
	return result.rowcount or 0


def main() -> None:
	parser = argparse.ArgumentParser(description="Seed or remove the Hands-on 7 demo alerts.")
	parser.add_argument(
		"--cleanup",
		action="store_true",
		help="remove only the exact DEMO-H7 alert messages created by this script",
	)
	args = parser.parse_args()

	with SessionLocal.begin() as session:
		if args.cleanup:
			deleted = cleanup_demo_alerts(session)
			alert_ids: list[int] = []
		else:
			inserted, skipped = seed_demo_alerts(session)
			alert_ids = session.scalars(
				select(AlertRow.id)
				.where(AlertRow.message.in_(DEMO_ALERT_MESSAGES))
				.order_by(AlertRow.id)
			).all()

	if args.cleanup:
		print(f"Removed {deleted} exact DEMO-H7 alerts.")
	else:
		print(f"Inserted {inserted} demo alerts; skipped {skipped} existing demo alerts.")
		print(f"Demo alert IDs: {alert_ids}")


if __name__ == "__main__":
	main()