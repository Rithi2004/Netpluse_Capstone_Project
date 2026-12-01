import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.db.database as database
import app.db.models
from app.db.database import Base
from app.models import DeviceCreate
from app.repositories.sqlalchemy_device_repository import SQLAlchemyDeviceRepository
from app.services.device_service import DeviceService


def test_online_to_offline_status_and_alert_roll_back_together(tmp_path, monkeypatch) -> None:
	engine = create_engine(
		f"sqlite:///{tmp_path / 'rollback.db'}",
		connect_args={"check_same_thread": False},
	)
	Base.metadata.create_all(bind=engine)
	test_session_factory = sessionmaker(
		bind=engine,
		autoflush=False,
		autocommit=False,
	)
	monkeypatch.setattr(database, "SessionLocal", test_session_factory)

	setup_session = test_session_factory()
	setup_repository = SQLAlchemyDeviceRepository(setup_session)
	setup_service = DeviceService(setup_repository)
	setup_service.register(
		DeviceCreate(
			device_id="rollback-01",
			name="Rollback router",
			device_type="router",
			ip_address="192.0.2.20",
			status="online",
		)
	)
	setup_session.commit()
	setup_session.close()

	dependency = database.get_session()
	request_session = next(dependency)
	request_repository = SQLAlchemyDeviceRepository(request_session)
	request_service = DeviceService(request_repository)
	request_service.update_status("rollback-01", "offline")

	with pytest.raises(RuntimeError, match="deliberate rollback"):
		dependency.throw(RuntimeError("deliberate rollback"))

	verification_session = test_session_factory()
	verification_repository = SQLAlchemyDeviceRepository(verification_session)
	device = verification_repository.get_device("rollback-01")

	assert device is not None
	assert device.status == "online"
	assert verification_repository.list_alerts() == []

	verification_session.close()
