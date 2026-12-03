from datetime import datetime
from ipaddress import IPv4Address
from typing import Literal

from pydantic import BaseModel, ConfigDict


DeviceType = Literal["router", "switch", "server"]
DeviceStatus = Literal["online", "offline"]


class DeviceCreate(BaseModel):
	model_config = ConfigDict(
		json_schema_extra={
			"examples": [
				{
					"device_id": "router-01",
					"name": "Main router",
					"device_type": "router",
					"ip_address": "192.168.1.10",
					"status": "online",
				}
			]
		}
	)

	device_id: str
	name: str
	device_type: DeviceType
	ip_address: IPv4Address
	status: DeviceStatus = "online"


class DeviceResponse(BaseModel):
	device_id: str
	name: str
	device_type: DeviceType
	ip_address: IPv4Address
	status: DeviceStatus


class DeviceSummary(BaseModel):
	total_devices: int
	online_count: int
	offline_count: int
	device_types: list[DeviceType]


class DeviceAlertCount(BaseModel):
	device_id: str
	name: str
	alert_count: int


class AnalyticsLatestAlert(BaseModel):
	alert_id: int
	device_id: str
	message: str
	timestamp: datetime


class DeviceAnalytics(BaseModel):
	total_devices: int
	online_devices: int
	offline_devices: int
	device_type_counts: dict[str, int]
	status_counts: dict[str, int]
	device_type_status_counts: dict[str, dict[str, int]]
	total_alerts: int
	alert_counts_per_device: list[DeviceAlertCount]
	repeated_alert_devices: list[DeviceAlertCount]
	latest_alerts: list[AnalyticsLatestAlert]


class StatusUpdate(BaseModel):
	model_config = ConfigDict(json_schema_extra={"examples": [{"status": "offline"}]})

	status: DeviceStatus


class AlertResponse(BaseModel):
	device_id: str
	message: str
	timestamp: datetime


class HealthResponse(BaseModel):
	status: Literal["ok"]
