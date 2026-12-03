from datetime import datetime, timezone
from typing import get_args

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.db.models import AlertRow, DeviceRow
from app.models import (
	AlertResponse,
	AnalyticsLatestAlert,
	DeviceAlertCount,
	DeviceAnalytics,
	DeviceResponse,
	DeviceStatus,
	DeviceType,
	StatusUpdate,
)


class SQLAlchemyDeviceRepository:
	def __init__(self, session: Session) -> None:
		self._session = session

	def _to_device_response(self, row: DeviceRow) -> DeviceResponse:
		return DeviceResponse(
			device_id=row.device_id,
			name=row.name,
			device_type=row.device_type,
			ip_address=row.ip_address,
			status=row.status,
		)

	def add_device(self, device: DeviceResponse) -> DeviceResponse:
		row = DeviceRow(
			device_id=device.device_id,
			name=device.name,
			device_type=device.device_type,
			ip_address=str(device.ip_address),
			status=device.status,
		)
		self._session.add(row)
		return self._to_device_response(row)

	def list_devices(self) -> list[DeviceResponse]:
		rows = self._session.scalars(select(DeviceRow).order_by(DeviceRow.device_id)).all()
		return [self._to_device_response(row) for row in rows]

	def get_device(self, device_id: str) -> DeviceResponse | None:
		row = self._session.scalar(select(DeviceRow).where(DeviceRow.device_id == device_id))
		return self._to_device_response(row) if row is not None else None

	def update_status(
		self, device_id: str, status: DeviceStatus | StatusUpdate
	) -> DeviceResponse | None:
		row = self._session.scalar(select(DeviceRow).where(DeviceRow.device_id == device_id))
		if row is None:
			return None

		status_value = status.status if isinstance(status, StatusUpdate) else StatusUpdate(status=status).status
		row.status = status_value
		return self._to_device_response(row)

	def save_alert(self, alert: AlertResponse) -> AlertResponse:
		row = AlertRow(
			device_id=alert.device_id,
			message=alert.message,
			timestamp=alert.timestamp,
		)
		self._session.add(row)
		return alert

	def list_alerts(self) -> list[AlertResponse]:
		rows = self._session.scalars(select(AlertRow).order_by(AlertRow.id)).all()
		return [
			AlertResponse(
				device_id=row.device_id,
				message=row.message,
				timestamp=(
					row.timestamp.replace(tzinfo=timezone.utc)
					if row.timestamp.tzinfo is None
					else row.timestamp
				),
			)
			for row in rows
		]

	def get_device_analytics(self) -> DeviceAnalytics:
		device_types = get_args(DeviceType)
		statuses = get_args(DeviceStatus)
		known_device_values = and_(
			or_(*(DeviceRow.status == status for status in statuses)),
			or_(*(DeviceRow.device_type == device_type for device_type in device_types)),
		)
		grouped_device_counts = self._session.execute(
			select(
				DeviceRow.device_type,
				DeviceRow.status,
				func.count(DeviceRow.device_id),
			)
			.where(known_device_values)
			.group_by(DeviceRow.device_type, DeviceRow.status)
			.order_by(DeviceRow.device_type, DeviceRow.status)
		).all()

		device_type_counts = dict.fromkeys(device_types, 0)
		status_counts = dict.fromkeys(statuses, 0)
		device_type_status_counts = {
			device_type: dict.fromkeys(statuses, 0) for device_type in device_types
		}
		for device_type, status, count in grouped_device_counts:
			device_type_counts[device_type] += count
			status_counts[status] += count
			device_type_status_counts[device_type][status] += count

		alert_counts_query = (
			select(
				DeviceRow.device_id,
				DeviceRow.name,
				func.count(AlertRow.id).label("alert_count"),
			)
			.outerjoin(AlertRow, AlertRow.device_id == DeviceRow.device_id)
			.group_by(DeviceRow.device_id, DeviceRow.name)
			.order_by(DeviceRow.device_id)
		)
		alert_counts_per_device = [
			DeviceAlertCount(
				device_id=device_id,
				name=name,
				alert_count=alert_count,
			)
			for device_id, name, alert_count in self._session.execute(alert_counts_query)
		]

		repeated_alerts_query = (
			select(
				DeviceRow.device_id,
				DeviceRow.name,
				func.count(AlertRow.id).label("alert_count"),
			)
			.join(AlertRow, AlertRow.device_id == DeviceRow.device_id)
			.group_by(DeviceRow.device_id, DeviceRow.name)
			.having(func.count(AlertRow.id) > 1)
			.order_by(func.count(AlertRow.id).desc(), DeviceRow.device_id)
		)
		repeated_alert_devices = [
			DeviceAlertCount(
				device_id=device_id,
				name=name,
				alert_count=alert_count,
			)
			for device_id, name, alert_count in self._session.execute(repeated_alerts_query)
		]

		latest_alerts_subquery = (
			select(
				AlertRow.id.label("alert_id"),
				AlertRow.device_id,
				AlertRow.message,
				AlertRow.timestamp,
				func.row_number()
				.over(
					partition_by=AlertRow.device_id,
					order_by=(AlertRow.timestamp.desc(), AlertRow.id.desc()),
				)
				.label("alert_rank"),
			)
			.subquery()
		)
		latest_alerts_query = (
			select(
				latest_alerts_subquery.c.alert_id,
				latest_alerts_subquery.c.device_id,
				latest_alerts_subquery.c.message,
				latest_alerts_subquery.c.timestamp,
			)
			.where(latest_alerts_subquery.c.alert_rank == 1)
			.order_by(
				latest_alerts_subquery.c.timestamp.desc(),
				latest_alerts_subquery.c.alert_id.desc(),
			)
		)
		latest_alerts = [
			AnalyticsLatestAlert(
				alert_id=alert_id,
				device_id=device_id,
				message=message,
				timestamp=(
					timestamp.replace(tzinfo=timezone.utc)
					if timestamp.tzinfo is None
					else timestamp
				),
			)
			for alert_id, device_id, message, timestamp in self._session.execute(
				latest_alerts_query
			)
		]

		total_alerts = self._session.scalar(select(func.count(AlertRow.id))) or 0
		total_devices = sum(status_counts.values())
		return DeviceAnalytics(
			total_devices=total_devices,
			online_devices=status_counts["online"],
			offline_devices=status_counts["offline"],
			device_type_counts=device_type_counts,
			status_counts=status_counts,
			device_type_status_counts=device_type_status_counts,
			total_alerts=total_alerts,
			alert_counts_per_device=alert_counts_per_device,
			repeated_alert_devices=repeated_alert_devices,
			latest_alerts=latest_alerts,
		)
