from asyncio import timeout
from unittest.mock import MagicMock

from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from pdataviewer.api.dependencies.database import get_database_engine


async def test_liveness_remains_available_during_database_failure(api_app: FastAPI, client: AsyncClient) -> None:
    engine = MagicMock(spec=AsyncEngine)
    connection = engine.connect.return_value.__aenter__.return_value
    connection.exec_driver_sql.side_effect = OperationalError(None, None, OSError("private connection details"))
    api_app.dependency_overrides[get_database_engine] = lambda: engine

    live = await client.get("/health/live")
    assert live.status_code == 200
    assert live.json() == "alive"
    engine.connect.assert_not_called()

    ready = await client.get("/health/ready")
    assert ready.status_code == 503
    assert ready.json() == {"detail": "Database unavailable"}


async def test_readiness_with_postgresql(client: AsyncClient) -> None:
    response = await client.get("/health/ready")

    assert response.status_code == 200
    assert response.json() == "ready"


async def test_readiness_times_out_waiting_for_a_connection_and_recovers(
    api_app: FastAPI, client: AsyncClient, db_engine: AsyncEngine
) -> None:
    engine = create_async_engine(db_engine.url, pool_size=1, max_overflow=0, pool_timeout=30)
    api_app.dependency_overrides[get_database_engine] = lambda: engine

    try:
        async with engine.connect(), timeout(5):
            response = await client.get("/health/ready")

        assert response.status_code == 503
        assert response.json() == {"detail": "Database unavailable"}

        recovered = await client.get("/health/ready")
        assert recovered.status_code == 200
    finally:
        await engine.dispose()
