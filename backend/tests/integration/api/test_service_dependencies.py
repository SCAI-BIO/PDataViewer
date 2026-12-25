from typing import Annotated

from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.api.dependencies import database, services
from pdataviewer.api.services.biomarkers import BiomarkerService
from pdataviewer.database.models import Cohort
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.parsers.biomarkers import parse_biomarkers


async def test_get_biomarker_service_uses_provided_repository(db_session: AsyncSession) -> None:
    repository = database.get_biomarker_repository(db_session)
    service = services.get_biomarker_service(repository)

    assert isinstance(service, BiomarkerService)
    assert service.repository is repository
    assert service.repository.session is db_session


async def test_service_dependency_injection_reuses_repository_and_session(db_session: AsyncSession) -> None:
    db_session.add(Cohort(name="Study A", color="#123456"))
    await db_session.commit()
    repository = database.get_biomarker_repository(db_session)

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(
        parse_biomarkers(
            b"participantNumber,cohort,measurement,diagnosis\n0,Study A,60,PD\n1,Study A,70,HC\n",
            variable_name="Age",
            cohort_map=cohort_map,
        )
    )
    await db_session.commit()

    app = FastAPI()

    @app.get("/probe")
    async def probe(
        session: Annotated[AsyncSession, Depends(database.get_session)],
        repository: Annotated[BiomarkerRepository, Depends(database.get_biomarker_repository)],
        service: Annotated[BiomarkerService, Depends(services.get_biomarker_service)],
    ) -> dict[str, bool | list[str]]:
        return {
            "shared_repository": service.repository is repository,
            "shared_session": service.repository.session is session,
            "diagnosis_options": await service.get_diagnosis_options("Age"),
        }

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        response = await client.get("/probe")

        assert response.status_code == 200
        assert response.json() == {
            "shared_repository": True,
            "shared_session": True,
            "diagnosis_options": ["Study A (HC Group)", "Study A (PD Group)", "Study A (Complete)"],
        }
