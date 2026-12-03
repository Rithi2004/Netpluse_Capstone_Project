from uuid import UUID

from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

import app.db.models
from app.db.database import Base
from app.db.models import DeviceRow
from scripts.seed_devices import SEED_DEVICES, seed_devices


def test_seed_devices_is_idempotent_and_preserves_existing_device(tmp_path) -> None:
	engine = create_engine(f"sqlite:///{tmp_path / 'seed.db'}")
	Base.metadata.create_all(bind=engine)
	session_factory = sessionmaker(
		bind=engine,
		autoflush=False,
		autocommit=False,
		expire_on_commit=False,
	)

	with session_factory.begin() as session:
		session.add(
			DeviceRow(
				device_id="123e4567-e89b-12d3-a456-426614174000",
				name="Cisco-Core-Router-01",
				device_type="router",
				ip_address="192.0.2.200",
				status="offline",
			)
		)
		session.add(
			DeviceRow(
				device_id="existing-by-ip",
				name="Existing device by IP",
				device_type="server",
				ip_address="10.20.60.21",
				status="online",
			)
		)

	with session_factory.begin() as session:
		assert seed_devices(session) == (len(SEED_DEVICES) - 2, 2)

	with session_factory.begin() as session:
		assert seed_devices(session) == (0, len(SEED_DEVICES))
		devices = session.scalars(select(DeviceRow).order_by(DeviceRow.name)).all()

	assert len(devices) == len(SEED_DEVICES)
	existing_by_name = next(
		device for device in devices if device.device_id == "123e4567-e89b-12d3-a456-426614174000"
	)
	assert existing_by_name.name == "Cisco-Core-Router-01"
	assert existing_by_name.ip_address == "192.0.2.200"
	existing_by_ip = next(device for device in devices if device.device_id == "existing-by-ip")
	assert existing_by_ip.name == "Existing device by IP"
	seeded = [
		device
		for device in devices
		if device.device_id not in {existing_by_name.device_id, existing_by_ip.device_id}
	]
	expected_seeded = {
		row
		for row in SEED_DEVICES
		if row[0] != "Cisco-Core-Router-01" and row[2] != "10.20.60.21"
	}
	assert {
		(device.name, device.device_type, device.ip_address, device.status)
		for device in seeded
	} == expected_seeded
	for device in seeded:
		UUID(device.device_id)
