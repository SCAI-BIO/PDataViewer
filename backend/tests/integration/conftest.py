import asyncio
import os
from collections.abc import AsyncIterator, Callable

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from pdataviewer.database.models import Base


def pytest_asyncio_loop_factories(
    config: pytest.Config, item: pytest.Item
) -> dict[str, Callable[[], asyncio.AbstractEventLoop]]:
    return {"selector": asyncio.SelectorEventLoop}


@pytest.fixture(scope="session")
def test_database_url() -> URL:
    database_url = os.getenv("TEST_DATABASE_URL")

    if not database_url:
        raise pytest.UsageError("TEST_DATABASE_URL must be configured for integration tests")

    url = make_url(database_url)

    if (
        url.drivername != "postgresql+psycopg"
        or url.database != "pdataviewer_test"
        or url.username != "pdataviewer_test"
        or url.host not in {"localhost", "127.0.0.1", "::1"}
        or url.port != 5433
        or url.query
    ):
        raise pytest.UsageError("Integration tests require the dedicated PostgreSQL test database")

    return url


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def db_engine(test_database_url: URL) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(
        test_database_url, poolclass=NullPool, connect_args={"connect_timeout": 5, "options": "-c search_path=public"}
    )

    try:
        async with engine.begin() as connection:
            result = await connection.execute(text("SELECT current_database(), current_user, current_schema()"))

            if tuple(result.one()) != ("pdataviewer_test", "pdataviewer_test", "public"):
                raise pytest.UsageError("Connected database does not match the test configuration")

            await connection.run_sync(Base.metadata.create_all)

        try:
            yield engine
        finally:
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.drop_all)

    finally:
        await engine.dispose()


@pytest_asyncio.fixture(autouse=True)
async def reset_database(db_engine: AsyncEngine) -> None:
    preparer = db_engine.dialect.identifier_preparer

    table_names = ", ".join(f"public.{preparer.quote_identifier(table.name)}" for table in Base.metadata.sorted_tables)

    async with db_engine.begin() as connection:
        await connection.execute(text(f"TRUNCATE TABLE {table_names} RESTART IDENTITY"))


@pytest_asyncio.fixture
async def db_session(db_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    session_factory = async_sessionmaker(bind=db_engine, expire_on_commit=False, autoflush=False)

    async with session_factory() as session:
        yield session
