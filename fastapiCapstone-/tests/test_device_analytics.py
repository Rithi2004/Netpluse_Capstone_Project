import asyncio
import json
from datetime import datetime, timezone
from urllib.parse import urlsplit

from fastapi import FastAPI
import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

import app.db.models
from app.db.database import Base
from app.db.models import AlertRow, DeviceRow
from app.dependencies import get_device_repository
from app.main import request_id_middleware
from app.repositories.sqlalchemy_device_repository import SQLAlchemyDeviceRepository
from app.routes.analytics import router as analytics_router


@pytest.fixture
def session_factory(tmp_path):
	engine = create_engine(
		f"sqlite:///{tmp_path / 'analytics.db'}",
		connect_args={"check_same_thread": False},
	)
	Base.metadata.create_all(bind=engine)
	factory = sessionmaker(bind=engine, autoflush=False, autocommit=False)
	yield factory
	engine.dispose()


def add_device(session, device_id: str, device_type: str, status: str) -> None:
	session.add(
		DeviceRow(
			device_id=device_id,
			name=f"{device_id} name",
			device_type=device_type,
			ip_address="192.0.2.10",
			status=status,
		)
	)


def add_alert(session, device_id: str, message: str, day: int) -> None:
	session.add(
		AlertRow(
			device_id=device_id,
			message=message,
			timestamp=datetime(2025, 1, day, tzinfo=timezone.utc),
		)
	)


def request(app: FastAPI, path: str, headers: dict[str, str] | None = None):
	parsed_path = urlsplit(path)
	messages: list[dict] = []

	async def run_request() -> None:
		async def receive() -> dict:
			return {"type": "http.request", "body": b"", "more_body": False}

		async def send(message: dict) -> None:
			messages.append(message)

		scope = {
			"type": "http",
			"asgi": {"version": "3.0", "spec_version": "2.3"},
			"http_version": "1.1",
			"method": "GET",
			"scheme": "http",
			"path": parsed_path.path,
			"raw_path": parsed_path.path.encode(),
			"query_string": parsed_path.query.encode(),
			"headers": [
				(name.lower().encode(), value.encode())
				for name, value in (headers or {}).items()
			],
			"client": ("testclient", 50000),
			"server": ("testserver", 80),
			"root_path": "",
		}
		await app(scope, receive, send)

	asyncio.run(run_request())
	response_start = next(message for message in messages if message["type"] == "http.response.start")
	response_body = b"".join(
		message.get("body", b"")
		for message in messages
		if message["type"] == "http.response.body"
	)
	return (
		response_start["status"],
		{key.decode(): value.decode() for key, value in response_start["headers"]},
		json.loads(response_body),
	)


def test_analytics_groups_devices_and_left_joins_zero_alert_devices(session_factory) -> None:
	with session_factory.begin() as session:
		add_device(session, "router-01", "router", "online")
		add_device(session, "server-01", "server", "offline")
		add_device(session, "switch-01", "switch", "online")
		add_alert(session, "router-01", "First alert", 1)

	with session_factory() as session:
		analytics = SQLAlchemyDeviceRepository(session).get_device_analytics()

	assert analytics.total_devices == 3
	assert analytics.online_devices == 2
	assert analytics.offline_devices == 1
	assert analytics.status_counts == {"online": 2, "offline": 1}
	assert analytics.device_type_counts == {"router": 1, "switch": 1, "server": 1}
	assert analytics.device_type_status_counts == {
		"router": {"online": 1, "offline": 0},
		"switch": {"online": 1, "offline": 0},
		"server": {"online": 0, "offline": 1},
	}
	assert analytics.total_alerts == 1
	assert [(item.device_id, item.alert_count) for item in analytics.alert_counts_per_device] == [
		("router-01", 1),
		("server-01", 0),
		("switch-01", 0),
	]


def test_analytics_uses_inner_join_having_and_latest_alert_subquery(session_factory) -> None:
	with session_factory.begin() as session:
		add_device(session, "router-01", "router", "online")
		add_device(session, "server-01", "server", "offline")
		add_alert(session, "router-01", "Old router alert", 1)
		add_alert(session, "router-01", "Newest router alert", 3)
		add_alert(session, "server-01", "Server alert", 2)

	with session_factory() as session:
		analytics = SQLAlchemyDeviceRepository(session).get_device_analytics()

	assert [(item.device_id, item.alert_count) for item in analytics.repeated_alert_devices] == [
		("router-01", 2)
	]
	assert [(item.device_id, item.message) for item in analytics.latest_alerts] == [
		("router-01", "Newest router alert"),
		("server-01", "Server alert"),
	]


def test_analytics_returns_empty_counts_and_lists_for_empty_database(session_factory) -> None:
	with session_factory() as session:
		analytics = SQLAlchemyDeviceRepository(session).get_device_analytics()

	assert analytics.total_devices == 0
	assert analytics.online_devices == 0
	assert analytics.offline_devices == 0
	assert analytics.device_type_counts == {"router": 0, "switch": 0, "server": 0}
	assert analytics.status_counts == {"online": 0, "offline": 0}
	assert analytics.device_type_status_counts == {
		"router": {"online": 0, "offline": 0},
		"switch": {"online": 0, "offline": 0},
		"server": {"online": 0, "offline": 0},
	}
	assert analytics.total_alerts == 0
	assert analytics.alert_counts_per_device == []
	assert analytics.repeated_alert_devices == []
	assert analytics.latest_alerts == []


def test_analytics_endpoint_returns_traced_json_without_mutating_records(session_factory) -> None:
	with session_factory.begin() as session:
		add_device(session, "router-01", "router", "online")
		add_alert(session, "router-01", "Router alert", 1)

	def repository_dependency():
		with session_factory() as session:
			yield SQLAlchemyDeviceRepository(session)

	app = FastAPI()
	app.include_router(analytics_router)
	app.middleware("http")(request_id_middleware)
	app.dependency_overrides[get_device_repository] = repository_dependency

	status_code, headers, body = request(
		app,
		"/analytics/devices",
		headers={"X-Request-ID": "analytics-test"},
	)

	assert status_code == 200
	assert headers["x-request-id"] == "analytics-test"
	assert body["total_devices"] == 1
	assert body["total_alerts"] == 1
	assert body["device_type_status_counts"]["router"] == {"online": 1, "offline": 0}
	assert body["latest_alerts"][0]["message"] == "Router alert"

	with session_factory() as session:
		assert session.scalar(select(func.count(DeviceRow.device_id))) == 1
		assert session.scalar(select(func.count(AlertRow.id))) == 1