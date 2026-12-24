import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.database.models import Race
from pdataviewer.database.repositories.race import RaceRepository


@pytest.fixture
def repository(db_session: AsyncSession) -> RaceRepository:
    return RaceRepository(db_session)


async def test_empty_database_returns_empty_results(repository: RaceRepository) -> None:
    assert await repository.get_all() == []
    assert await repository.get_name_to_id_map() == {}


async def test_ensure_categories_normalizes_and_persists_names(
    repository: RaceRepository, db_engine: AsyncEngine
) -> None:
    categories = (" White ", "Asian", "Black or African American", "White", " Asian ")
    await repository.ensure_categories(category for category in categories)

    await repository.session.commit()
    async with AsyncSession(db_engine) as verification_session:
        verification_repository = RaceRepository(verification_session)
        races = await verification_repository.get_all()

        assert [race.race for race in races] == ["Asian", "Black or African American", "White"]
        assert len({race.id for race in races}) == 3
        assert all(race.id > 0 for race in races)


async def test_get_all_returns_sorted_categories_and_identifier_map(
    repository: RaceRepository, db_session: AsyncSession
) -> None:
    white = Race(race="White")
    asian = Race(race="Asian")
    black = Race(race="Black or African American")
    db_session.add_all([white, asian, black])
    await db_session.commit()
    races = await repository.get_all()

    assert [race.race for race in races] == ["Asian", "Black or African American", "White"]

    assert await repository.get_name_to_id_map() == {
        "Asian": asian.id,
        "Black or African American": black.id,
        "White": white.id,
    }


async def test_ensure_categories_preserves_existing_identifiers(repository: RaceRepository) -> None:
    await repository.ensure_categories(["White", "Asian"])
    original_ids = await repository.get_name_to_id_map()
    await repository.ensure_categories(["White", "Asian", "Black or African American", "White"])
    current_ids = await repository.get_name_to_id_map()

    assert len(current_ids) == 3
    assert current_ids["White"] == original_ids["White"]
    assert current_ids["Asian"] == original_ids["Asian"]
    assert len(set(current_ids.values())) == 3
    assert await repository.get_name_to_id_map() == current_ids

    await repository.ensure_categories(["White", "Asian"])

    assert await repository.get_name_to_id_map() == current_ids


async def test_ensure_categories_handles_empty_input(repository: RaceRepository) -> None:
    await repository.ensure_categories(["White"])
    original_ids = await repository.get_name_to_id_map()
    await repository.ensure_categories([])

    assert await repository.get_name_to_id_map() == original_ids


@pytest.mark.parametrize("invalid_category", ["", " "])
async def test_ensure_categories_rejects_invalid_names_atomically(
    repository: RaceRepository, invalid_category: str
) -> None:
    await repository.ensure_categories(["White"])
    original_ids = await repository.get_name_to_id_map()

    with pytest.raises(ValueError, match="race"):
        await repository.ensure_categories(["Asian", invalid_category])

    assert await repository.get_name_to_id_map() == original_ids


async def test_ensure_categories_rolls_back_database_errors(
    repository: RaceRepository, db_session: AsyncSession
) -> None:
    await repository.ensure_categories(["White"])
    original_ids = await repository.get_name_to_id_map()
    await db_session.commit()
    await db_session.execute(text("ALTER TABLE race ADD CONSTRAINT test_reject_race CHECK (race <> 'Rejected')"))

    with pytest.raises(IntegrityError, match="test_reject_race"):
        await repository.ensure_categories(["Asian", "Rejected"])

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_name_to_id_map() == original_ids

    await repository.ensure_categories(["Asian", "Rejected"])
    current_ids = await repository.get_name_to_id_map()

    assert set(current_ids) == {"White", "Asian", "Rejected"}
    assert current_ids["White"] == original_ids["White"]


async def test_database_rejects_duplicate_race_categories(
    repository: RaceRepository, db_session: AsyncSession
) -> None:
    db_session.add_all([Race(race="White"), Race(race="White")])

    with pytest.raises(IntegrityError):
        await db_session.commit()

    await db_session.rollback()

    assert await repository.get_all() == []
