from collections.abc import Callable
from contextlib import asynccontextmanager
from typing import Annotated
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from pdataviewer.api.dependencies import database
from pdataviewer.database.models import Cohort
from pdataviewer.database.repositories import (
    AnalyticsRepository,
    BiomarkerRepository,
    CohortRaceRepository,
    CohortRepository,
    ConceptRepository,
    LongitudinalRepository,
    RaceRepository,
)
from pdataviewer.database.repositories.base import BaseRepository


async def test_get_session_provides_usable_session_and_closes_it(
    db_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with asynccontextmanager(database.get_session)() as session:
        assert isinstance(session, AsyncSession)
        assert session.bind is db_engine
        assert session.autoflush is False
        assert session.sync_session.expire_on_commit is False

        close = AsyncMock(wraps=session.close)
        monkeypatch.setattr(session, "close", close)
        session.add(Cohort(name="Study A", color="#123456"))
        await session.commit()

    close.assert_awaited_once_with()

    assert not session.in_transaction()

    async with AsyncSession(db_engine) as verification_session:
        result = await verification_session.execute(select(Cohort.name))

        assert result.scalars().all() == ["Study A"]


async def test_get_session_does_not_commit_implicitly(db_engine: AsyncEngine) -> None:
    async with asynccontextmanager(database.get_session)() as session:
        session.add(Cohort(name="Study A", color="#123456"))
        await session.flush()
        count = await session.scalar(select(func.count()).select_from(Cohort))

        assert count == 1

    assert not session.in_transaction()

    async with AsyncSession(db_engine) as verification_session:
        count = await verification_session.scalar(select(func.count()).select_from(Cohort))

        assert count == 0


async def test_get_session_rolls_back_and_propagates_exceptions(
    db_engine: AsyncEngine, session_factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    session = session_factory()
    rollback = AsyncMock(wraps=session.rollback)
    close = AsyncMock(wraps=session.close)
    monkeypatch.setattr(session, "rollback", rollback)
    monkeypatch.setattr(session, "close", close)
    factory = Mock(return_value=session)
    monkeypatch.setattr(database, "AsyncSessionLocal", factory)

    with pytest.raises(RuntimeError, match="Request processing failed"):
        async with asynccontextmanager(database.get_session)() as provided_session:
            assert provided_session is session

            provided_session.add(Cohort(name="Study A", color="#123456"))
            await provided_session.flush()
            count = await provided_session.scalar(select(func.count()).select_from(Cohort))

            assert count == 1

            raise RuntimeError("Request processing failed")

    factory.assert_called_once_with()
    rollback.assert_awaited_once_with()
    close.assert_awaited_once_with()

    assert not session.in_transaction()

    async with AsyncSession(db_engine) as verification_session:
        count = await verification_session.scalar(select(func.count()).select_from(Cohort))

        assert count == 0


@pytest.mark.parametrize(
    ("provider", "expected_type"),
    [
        (database.get_analytics_repository, AnalyticsRepository),
        (database.get_longitudinal_repository, LongitudinalRepository),
        (database.get_cohort_repository, CohortRepository),
        (database.get_concept_repository, ConceptRepository),
        (database.get_biomarker_repository, BiomarkerRepository),
        (database.get_race_repository, RaceRepository),
        (database.get_cohort_race_repository, CohortRaceRepository),
    ],
)
async def test_repository_dependencies_use_provided_session(
    db_session: AsyncSession, provider: Callable[[AsyncSession], BaseRepository], expected_type: type[BaseRepository]
) -> None:
    repository = provider(db_session)

    assert isinstance(repository, expected_type)
    assert repository.session is db_session

    if isinstance(repository, (AnalyticsRepository, LongitudinalRepository, ConceptRepository, BiomarkerRepository)):
        assert isinstance(repository.cohort_repository, CohortRepository)
        assert repository.cohort_repository.session is db_session


async def test_dependency_injection_reuses_session_within_request() -> None:
    app = FastAPI()
    observed_sessions: list[AsyncSession] = []

    @app.get("/probe")
    async def probe(
        session: Annotated[AsyncSession, Depends(database.get_session)],
        cohorts: Annotated[CohortRepository, Depends(database.get_cohort_repository)],
        concepts: Annotated[ConceptRepository, Depends(database.get_concept_repository)],
    ) -> dict[str, bool]:
        observed_sessions.append(session)

        return {
            "shared_session": (
                cohorts.session is session
                and concepts.session is session
                and concepts.cohort_repository.session is session
            ),
            "empty_cohorts": await cohorts.get_names() == [],
        }

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        for _ in range(2):
            response = await client.get("/probe")

            assert response.status_code == 200
            assert response.json() == {"shared_session": True, "empty_cohorts": True}

    assert len(observed_sessions) == 2
    assert observed_sessions[0] is not observed_sessions[1]
    assert all(not session.in_transaction() for session in observed_sessions)


async def test_get_database_engine_returns_configured_engine(db_engine: AsyncEngine) -> None:
    assert database.get_database_engine() is db_engine


async def test_dispose_engine_disposes_connection_pool(db_engine: AsyncEngine) -> None:
    original_pool = db_engine.pool
    await database.dispose_engine()

    assert db_engine.pool is not original_pool

    async with db_engine.connect() as connection:
        result = await connection.execute(text("SELECT 1"))

        assert result.scalar_one() == 1
