from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.dependencies import get_session
from app.models import HealthResponse


router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def get_health(
	session: Session = Depends(get_session, scope="function"),
) -> HealthResponse:
	return HealthResponse(status="ok")