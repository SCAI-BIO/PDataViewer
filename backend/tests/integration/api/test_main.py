import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import inspect
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.api import main
from pdataviewer.api.dependencies import authentication
from pdataviewer.database.models import Base, Cohort

EXPECTED_ROUTES = {
    "/version": "get",
    "/health/live": "get",
    "/health/ready": "get",
    "/cohorts/": "get",
    "/cohorts/metadata": "get",
    "/cdm/variables": "get",
    "/cdm/modalities": "get",
    "/study-picker/variables": "get",
    "/study-picker/rank": "post",
    "/visualization/chords/": "get",
    "/biomarkers/": "get",
    "/biomarkers/cohorts": "get",
    "/biomarkers/diagnoses": "get",
    "/biomarkers/cohorts/{cohort}/diagnoses/{diagnosis}": "get",
    "/longitudinal/": "get",
    "/longitudinal/{variable}": "get",
    "/longitudinal/{variable}/{cohort}": "get",
    "/races/": "get",
    "/races/distribution": "get",
    "/races/cohorts": "get",
    "/races/cohorts/{cohort_name}": "get",
    "/database/import": "post",
    "/database/delete": "delete",
}


async def get_table_names(engine: AsyncEngine) -> set[str]:
    async with engine.connect() as connection:
        names = await connection.run_sync(
            lambda sync_connection: inspect(sync_connection).get_table_names(schema="public")
        )

    return set(names)


async def test_get_current_version_returns_configured_version(client: AsyncClient) -> None:
    response = await client.get("/version")

    assert response.status_code == 200
    assert response.json() == main.APP_VERSION
    assert response.headers["content-type"].startswith("application/json")


async def test_application_root_redirects_to_swagger(client: AsyncClient) -> None:
    response = await client.get("/", follow_redirects=False)

    assert response.status_code == 307
    assert response.headers["location"] == "/docs"


@pytest.mark.parametrize(("endpoint", "expected_content"), [("/docs", "SwaggerUIBundle"), ("/redoc", "<redoc")])
async def test_application_serves_api_documentation(client: AsyncClient, endpoint: str, expected_content: str) -> None:
    response = await client.get(endpoint)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert expected_content in response.text
    assert "/openapi.json" in response.text


async def test_openapi_schema_contains_metadata_routes_and_security(client: AsyncClient) -> None:
    response = await client.get("/openapi.json")

    assert response.status_code == 200

    schema = response.json()
    info = schema["info"]

    assert info["title"] == main.APP_TITLE
    assert info["description"] == main.APP_DESCRIPTION
    assert info["version"] == main.APP_VERSION
    assert info["contact"] == main.CONTACT_INFO
    assert info["license"] == main.LICENSE_INFO
    assert info["termsOfService"] == "https://www.scai.fraunhofer.de"

    paths = schema["paths"]

    for path, method in EXPECTED_ROUTES.items():
        assert path in paths
        assert method in paths[path]

    assert "/" not in paths
    assert "security" not in paths["/cohorts/"]["get"]
    assert "security" not in paths["/version"]["get"]
    assert paths["/database/import"]["post"]["security"] == [{"OAuth2PasswordBearer": []}]
    assert paths["/database/delete"]["delete"]["security"] == [{"OAuth2PasswordBearer": []}]

    security_scheme = schema["components"]["securitySchemes"]["OAuth2PasswordBearer"]

    assert security_scheme["type"] == "oauth2"

    assert security_scheme["flows"]["password"]["tokenUrl"] == (
        f"{authentication.KEYCLOAK_ISSUER}/protocol/openid-connect/token"
    )


async def test_cors_allows_configured_origin(client: AsyncClient) -> None:
    origin = main.ALLOWED_ORIGINS[0]
    response = await client.get("/version", headers={"Origin": origin})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"
    assert "origin" in response.headers["vary"].lower()


async def test_cors_does_not_allow_unconfigured_origin(client: AsyncClient) -> None:
    response = await client.get("/version", headers={"Origin": "null"})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


async def test_cors_accepts_preflight_from_configured_origin(client: AsyncClient) -> None:
    origin = main.ALLOWED_ORIGINS[0]

    response = await client.options(
        "/database/import",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization, content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"

    allowed_methods = {method.strip() for method in response.headers["access-control-allow-methods"].split(",")}
    allowed_headers = {
        header.strip().lower() for header in response.headers["access-control-allow-headers"].split(",")
    }

    assert "POST" in allowed_methods
    assert {"authorization", "content-type"} <= allowed_headers


async def test_cors_rejects_preflight_from_unconfigured_origin(client: AsyncClient) -> None:
    response = await client.options(
        "/database/import",
        headers={
            "Origin": "null",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization",
        },
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


async def test_application_lifespan_creates_missing_tables_and_disposes_engine(
    api_app: FastAPI, client: AsyncClient, db_engine: AsyncEngine
) -> None:
    expected_tables = set(Base.metadata.tables)
    original_pool = db_engine.pool

    try:
        async with db_engine.begin() as connection:
            await connection.run_sync(Base.metadata.drop_all)

        assert expected_tables.isdisjoint(await get_table_names(db_engine))

        async with api_app.router.lifespan_context(api_app):
            assert expected_tables <= await get_table_names(db_engine)

            response = await client.get("/cohorts/")

            assert response.status_code == 200
            assert response.json() == []
            assert db_engine.pool is original_pool

        assert db_engine.pool is not original_pool
        assert expected_tables <= await get_table_names(db_engine)

    finally:
        async with db_engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)


async def test_application_lifespan_preserves_data_and_disposes_engine_on_exception(
    api_app: FastAPI, client: AsyncClient, db_engine: AsyncEngine
) -> None:
    async with AsyncSession(db_engine) as session:
        session.add(Cohort(name="Study A", color="#123456"))
        await session.commit()

    original_pool = db_engine.pool

    with pytest.raises(RuntimeError, match="Lifespan test failure"):
        async with api_app.router.lifespan_context(api_app):
            response = await client.get("/cohorts/")

            assert response.status_code == 200
            assert response.json() == ["Study A"]

            raise RuntimeError("Lifespan test failure")

    assert db_engine.pool is not original_pool

    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == ["Study A"]
