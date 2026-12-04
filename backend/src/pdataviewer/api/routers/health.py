from asyncio import timeout
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncEngine

from pdataviewer.api.dependencies.database import get_database_engine

router = APIRouter(prefix="/health", tags=["health"])
READINESS_TIMEOUT_SECONDS = 2


@router.get("/live")
async def liveness() -> Literal["alive"]:
    """Report that the API is responding."""
    return "alive"


@router.get("/ready", responses={503: {"description": "Database unavailable or readiness check timed out."}})
async def readiness(engine: Annotated[AsyncEngine, Depends(get_database_engine)]) -> Literal["ready"]:
    """Check that the application can acquire a database connection and execute a query."""
    try:
        async with timeout(READINESS_TIMEOUT_SECONDS), engine.connect() as connection:
            await connection.exec_driver_sql("SELECT 1")
    except (TimeoutError, SQLAlchemyError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable") from error

    return "ready"
