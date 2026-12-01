from datetime import timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import AlertRow, DeviceRow
from app.models import AlertResponse, DeviceResponse, DeviceStatus, StatusUpdate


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
