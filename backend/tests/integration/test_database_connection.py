import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort


@pytest.mark.parametrize("cohort_name", ["Study A", "Study B"])
async def test_database_session_supports_isolated_commits(db_session: AsyncSession, cohort_name: str) -> None:
    count_statement = select(func.count()).select_from(Cohort)

    assert await db_session.scalar(count_statement) == 0

    cohort = Cohort(name=cohort_name, color="#123456")

    db_session.add(cohort)
    await db_session.commit()

    assert cohort.id == 1
    assert await db_session.scalar(count_statement) == 1
