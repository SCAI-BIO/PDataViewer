from typing import cast
from unittest.mock import MagicMock, create_autospec

import pytest

from pdataviewer.api.services.biomarkers import BiomarkerService
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository


@pytest.fixture
def repository() -> MagicMock:
    return create_autospec(BiomarkerRepository, instance=True, spec_set=True)


@pytest.fixture
def service(repository: MagicMock) -> BiomarkerService:
    return BiomarkerService(cast(BiomarkerRepository, repository))


async def test_get_diagnosis_options_adds_complete_for_multiple_groups(
    service: BiomarkerService, repository: MagicMock
) -> None:
    repository.get_diagnoses_by_cohort.return_value = {"Study A": ["HC", "PD"], "Study B": ["PD"]}
    result = await service.get_diagnosis_options("Age")

    assert result == ["Study A (HC Group)", "Study A (PD Group)", "Study A (Complete)", "Study B (PD Group)"]

    repository.get_diagnoses_by_cohort.assert_awaited_once_with("Age")


async def test_get_diagnosis_options_handles_empty_results(service: BiomarkerService, repository: MagicMock) -> None:
    repository.get_diagnoses_by_cohort.return_value = {}

    assert await service.get_diagnosis_options("Age") == []

    repository.get_diagnoses_by_cohort.assert_awaited_once_with("Age")


@pytest.mark.parametrize(("diagnosis", "expected_filter"), [("HC", "HC"), ("PD", "PD"), ("Complete", None)])
async def test_get_measurements_forwards_correct_diagnosis_filter(
    service: BiomarkerService, repository: MagicMock, diagnosis: str, expected_filter: str | None
) -> None:
    repository.get_measurement_values.return_value = [60.0, 65.0, 70.0]
    result = await service.get_measurements(variable="Age", cohort_name="Study A", diagnosis=diagnosis)

    assert result == [60.0, 65.0, 70.0]

    repository.get_measurement_values.assert_awaited_once_with(
        variable="Age", cohort_name="Study A", diagnosis=expected_filter
    )


async def test_get_measurements_handles_empty_results(service: BiomarkerService, repository: MagicMock) -> None:
    repository.get_measurement_values.return_value = []
    result = await service.get_measurements(variable="Age", cohort_name="Study A", diagnosis="PD")

    assert result == []

    repository.get_measurement_values.assert_awaited_once_with(variable="Age", cohort_name="Study A", diagnosis="PD")
