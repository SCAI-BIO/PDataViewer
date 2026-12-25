import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort
from pdataviewer.database.repositories.cohort_race import CohortRaceRepository
from pdataviewer.database.repositories.race import RaceRepository
from pdataviewer.parsers.cohort_race import parse_counts

RACES_ENDPOINT = "/races/"
DISTRIBUTION_ENDPOINT = "/races/distribution"
COHORTS_ENDPOINT = "/races/cohorts"
CSV_HEADER = b"cohort,race,selected_count,valid_count,unknown_count,missing_count\n"

type RaceResponse = list[dict[str, str | int]]

STUDY_A_DISTRIBUTION: RaceResponse = [
    {"name": "White", "value": 6, "validCount": 10, "unknownCount": 2, "missingCount": 1},
    {"name": "Asian", "value": 4, "validCount": 11, "unknownCount": 1, "missingCount": 1},
]

STUDY_B_DISTRIBUTION: RaceResponse = [
    {"name": "Asian", "value": 4, "validCount": 8, "unknownCount": 0, "missingCount": 2},
    {"name": "White", "value": 2, "validCount": 7, "unknownCount": 1, "missingCount": 2},
    {"name": "Black or African American", "value": 0, "validCount": 9, "unknownCount": 0, "missingCount": 1},
]

ALL_COHORTS_DISTRIBUTION: RaceResponse = [
    {"name": "Asian", "value": 8, "validCount": 19, "unknownCount": 1, "missingCount": 3},
    {"name": "White", "value": 8, "validCount": 17, "unknownCount": 3, "missingCount": 3},
    {"name": "Black or African American", "value": 0, "validCount": 9, "unknownCount": 0, "missingCount": 1},
]

STUDY_A_COUNTS: RaceResponse = [
    {"name": "Asian", "selectedCount": 4, "validCount": 11, "unknownCount": 1, "missingCount": 1},
    {"name": "White", "selectedCount": 6, "validCount": 10, "unknownCount": 2, "missingCount": 1},
]

STUDY_B_COUNTS: RaceResponse = [
    {"name": "Asian", "selectedCount": 4, "validCount": 8, "unknownCount": 0, "missingCount": 2},
    {"name": "Black or African American", "selectedCount": 0, "validCount": 9, "unknownCount": 0, "missingCount": 1},
    {"name": "White", "selectedCount": 2, "validCount": 7, "unknownCount": 1, "missingCount": 2},
]


@pytest_asyncio.fixture
async def seeded_races(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            Cohort(name="Study C", color="#333333"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study A", color="#111111"),
        ]
    )

    await db_session.commit()
    race_repository = RaceRepository(db_session)
    await race_repository.ensure_categories(["White"])
    repository = CohortRaceRepository(db_session)

    await repository.import_counts(
        parse_counts(
            CSV_HEADER
            + (
                b"Study A,White,6,10,2,1\n"
                b"Study A,Asian,4,11,1,1\n"
                b"Study B,White,2,7,1,2\n"
                b"Study B,Asian,4,8,0,2\n"
                b"Study B,Black or African American,0,9,0,1\n"
            )
        )
    )
    await race_repository.ensure_categories(["Native Hawaiian or Other Pacific Islander"])
    await db_session.commit()


@pytest.mark.parametrize(
    "endpoint", [RACES_ENDPOINT, DISTRIBUTION_ENDPOINT, COHORTS_ENDPOINT, f"{COHORTS_ENDPOINT}/Study A"]
)
async def test_race_endpoints_return_empty_results(client: AsyncClient, endpoint: str) -> None:
    response = await client.get(endpoint)

    assert response.status_code == 200
    assert response.json() == []


async def test_get_race_categories_returns_unique_sorted_categories(client: AsyncClient, seeded_races: None) -> None:
    response = await client.get(RACES_ENDPOINT)

    assert response.status_code == 200
    assert response.json() == [
        "Asian",
        "Black or African American",
        "Native Hawaiian or Other Pacific Islander",
        "White",
    ]


async def test_get_race_cohorts_returns_only_cohorts_with_race_data(client: AsyncClient, seeded_races: None) -> None:
    response = await client.get(COHORTS_ENDPOINT)

    assert response.status_code == 200
    assert response.json() == ["Study A", "Study B"]


@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ([], ALL_COHORTS_DISTRIBUTION),
        ([("cohorts", "Study A")], STUDY_A_DISTRIBUTION),
        ([("cohorts", "Study B")], STUDY_B_DISTRIBUTION),
        ([("cohorts", "Study A"), ("cohorts", "Study B")], ALL_COHORTS_DISTRIBUTION),
        ([("cohorts", "Study A"), ("cohorts", "Study A"), ("cohorts", "Study B")], ALL_COHORTS_DISTRIBUTION),
        ([("cohorts", "Study A"), ("cohorts", "Unknown")], STUDY_A_DISTRIBUTION),
        ([("cohorts", "Unknown")], []),
        ([("cohorts", "Study C")], []),
        ([("cohorts", "")], []),
        ([("cohorts", "Study A,Study B")], []),
    ],
)
async def test_get_race_distribution_aggregates_and_filters_cohorts(
    client: AsyncClient, seeded_races: None, params: list[tuple[str, str]], expected: RaceResponse
) -> None:
    response = await client.get(DISTRIBUTION_ENDPOINT, params=tuple(params))

    assert response.status_code == 200
    assert response.json() == expected


@pytest.mark.parametrize(
    ("cohort_name", "expected"),
    [("Study A", STUDY_A_COUNTS), ("Study B", STUDY_B_COUNTS), ("Study C", []), ("Unknown", [])],
)
async def test_get_cohort_race_data_returns_matching_counts(
    client: AsyncClient, seeded_races: None, cohort_name: str, expected: RaceResponse
) -> None:
    response = await client.get(f"{COHORTS_ENDPOINT}/{cohort_name}")

    assert response.status_code == 200

    records = sorted(response.json(), key=lambda record: record["name"])

    assert records == expected
