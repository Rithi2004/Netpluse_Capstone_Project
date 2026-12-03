from fastapi import APIRouter, Depends

from app.dependencies import get_device_repository
from app.models import DeviceAnalytics
from app.repositories.contracts import AnalyticsRepository


router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/devices", response_model=DeviceAnalytics)
def get_device_analytics(
	repository: AnalyticsRepository = Depends(get_device_repository),
) -> DeviceAnalytics:
	return repository.get_device_analytics()