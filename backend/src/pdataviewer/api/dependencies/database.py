from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from pdataviewer.api.config import DATABASE_URL
from pdataviewer.database.repositories import AnalyticsRepository, CohortRepository, LongitudinalRepository
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository
from pdataviewer.database.repositories.cohort_race import CohortRaceRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.database.repositories.race import RaceRepository

engine: AsyncEngine = create_async_engine(
    DATABASE_URL, pool_size=10, max_overflow=20, pool_timeout=30, pool_pre_ping=True, pool_recycle=1800
)

AsyncSessionLocal = async_sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)


async def get_session() -> AsyncGenerator[AsyncSession]:
    """Provide one database session for the current request."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise


def get_analytics_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> AnalyticsRepository:
    """Provide the analytics repository."""
    cohort_repository = CohortRepository(session)
    return AnalyticsRepository(session=session, cohort_repository=cohort_repository)


def get_longitudinal_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> LongitudinalRepository:
    """Provide the longitudinal repository."""
    cohort_repository = CohortRepository(session)
    return LongitudinalRepository(session=session, cohort_repository=cohort_repository)


def get_cohort_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> CohortRepository:
    """Provide the cohort repository."""
    return CohortRepository(session)


def get_concept_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> ConceptRepository:
    """Provide the concept repository."""
    cohort_repository = CohortRepository(session)
    return ConceptRepository(session=session, cohort_repository=cohort_repository)


def get_biomarker_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> BiomarkerRepository:
    """Provide the biomarker repository."""
    cohort_repository = CohortRepository(session)
    return BiomarkerRepository(session=session, cohort_repository=cohort_repository)


def get_race_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> RaceRepository:
    """Provide the race repository."""
    return RaceRepository(session=session)


def get_cohort_race_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> CohortRaceRepository:
    """Provide the cohort race repository."""
    return CohortRaceRepository(session=session)


def get_database_engine() -> AsyncEngine:
    """Provide the application database engine."""
    return engine


async def dispose_engine() -> None:
    """Dispose of the database connection pool."""
    await engine.dispose()
