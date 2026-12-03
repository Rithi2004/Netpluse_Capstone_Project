from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

import app.db.models
from app.db.database import Base
from app.db.models import AlertRow, DeviceRow
from app.repositories.sqlalchemy_device_repository import SQLAlchemyDeviceRepository
from scripts.seed_demo_alerts import (
	DEMO_ALERT_MESSAGES,
	cleanup_demo_alerts,
	seed_demo_alerts,
)


def make_session_factory(tmp_path):
	from sqlalchemy import create_engine

	engine = create_engine(
		f"sqlite:///{tmp_path / 'demo-alerts.db'}",
		connect_args={"check_same_thread": False},
	)
	Base.metadata.create_all(bind=engine)
	return engine, sessionmaker(bind=engine, autoflush=False, autocommit=False)


def add_target_devices(session) -> None:
	session.add_all(
		[
			DeviceRow(
				device_id="demo-router-id",
				name="Cisco-Core-Router-01",
				device_type="router",
				ip_address="192.0.2.11",
				status="online",
			),
			DeviceRow(
				device_id="demo-backup-id",
				name="Backup-Server-03",
				device_type="server",
				ip_address="192.0.2.12",
				status="offline",
			),
		]
	)
	session.flush()


def test_demo_alert_seed_is_idempotent_and_exercises_analytics(tmp_path) -> None:
	engine, session_factory = make_session_factory(tmp_path)
	with session_factory.begin() as session:
		add_target_devices(session)
		original_devices = session.execute(
			select(DeviceRow.device_id, DeviceRow.name, DeviceRow.status).order_by(
				DeviceRow.device_id
			)
		).all()

	with session_factory.begin() as session:
		assert seed_demo_alerts(session) == (3, 0)

	with session_factory.begin() as session:
		assert seed_demo_alerts(session) == (0, 3)
		alerts = session.execute(
			select(AlertRow.id, AlertRow.device_id, AlertRow.message).order_by(AlertRow.id)
		).all()
		device_alert_counts = session.execute(
			select(DeviceRow.name, func.count(AlertRow.id))
			.join(AlertRow, AlertRow.device_id == DeviceRow.device_id)
			.group_by(DeviceRow.name)
			.having(func.count(AlertRow.id) > 1)
		).all()
		analytics = SQLAlchemyDeviceRepository(session).get_device_analytics()
		current_devices = session.execute(
			select(DeviceRow.device_id, DeviceRow.name, DeviceRow.status).order_by(
				DeviceRow.device_id
			)
		).all()

	assert len(alerts) == 3
	assert {alert.message for alert in alerts} == set(DEMO_ALERT_MESSAGES)
	assert all(alert.device_id in {"demo-router-id", "demo-backup-id"} for alert in alerts)
	assert device_alert_counts == [("Cisco-Core-Router-01", 2)]
	assert current_devices == original_devices
	assert analytics.total_alerts == 3
	assert [(device.name, device.alert_count) for device in analytics.repeated_alert_devices] == [
		("Cisco-Core-Router-01", 2)
	]
	assert [alert.message for alert in analytics.latest_alerts] == [
		"DEMO-H7-A03: Backup probe missed.",
		"DEMO-H7-A02: Router uplink recovered.",
	]
	engine.dispose()


def test_demo_alert_cleanup_preserves_unrelated_alerts(tmp_path) -> None:
	engine, session_factory = make_session_factory(tmp_path)
	with session_factory.begin() as session:
		add_target_devices(session)
		session.add(
			AlertRow(
				device_id="demo-router-id",
				message="Manual alert preserved by cleanup.",
				timestamp=datetime.now(timezone.utc),
			)
		)

	with session_factory.begin() as session:
		assert seed_demo_alerts(session) == (3, 0)

	with session_factory.begin() as session:
		assert cleanup_demo_alerts(session) == 3
		assert cleanup_demo_alerts(session) == 0
		remaining_alerts = session.execute(
			select(AlertRow.message, AlertRow.device_id)
		).all()
		device_count = session.scalar(select(func.count(DeviceRow.device_id)))

	assert remaining_alerts == [
		("Manual alert preserved by cleanup.", "demo-router-id")
	]
	assert device_count == 2
	engine.dispose()