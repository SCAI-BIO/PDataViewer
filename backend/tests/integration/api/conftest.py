from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock

import jwt
import pytest
import pytest_asyncio
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey, generate_private_key
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from jwt import PyJWKClient
from jwt.algorithms import RSAAlgorithm
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from pdataviewer.api import dependencies, main
from pdataviewer.api.dependencies import authentication, database
from pdataviewer.api.tasks import import_tasks

TEST_KEY_ID = "integration-test-key"
TEST_BASE_URL = "http://testserver"


@pytest.fixture
def session_factory(db_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Create sessions connected exclusively to the test database."""
    return async_sessionmaker(bind=db_engine, expire_on_commit=False, autoflush=False)


@pytest.fixture(autouse=True)
def api_app(
    db_engine: AsyncEngine, session_factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> FastAPI:
    """Isolate all application database access."""

    # Request dependencies.
    monkeypatch.setattr(database, "engine", db_engine)
    monkeypatch.setattr(database, "AsyncSessionLocal", session_factory)

    # Re-exported database dependencies.
    monkeypatch.setattr(dependencies, "engine", db_engine)
    monkeypatch.setattr(dependencies, "AsyncSessionLocal", session_factory)

    # Application lifespan.
    monkeypatch.setattr(main, "engine", db_engine)

    # Background import tasks.
    monkeypatch.setattr(import_tasks, "AsyncSessionLocal", session_factory)

    # Prevent dependency overrides from leaking between tests.
    monkeypatch.setattr(main.app, "dependency_overrides", {})
    return main.app


@pytest.fixture(scope="session")
def signing_key() -> RSAPrivateKey:
    """Generate an RSA signing key exclusively for integration tests."""
    return generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture(autouse=True)
def offline_jwks(signing_key: RSAPrivateKey, monkeypatch: pytest.MonkeyPatch) -> Mock:
    """Replace remote Keycloak JWKS retrieval with a local public key."""
    public_jwk = RSAAlgorithm.to_jwk(signing_key.public_key(), as_dict=True)

    assert isinstance(public_jwk, dict)

    public_jwk.update({"kid": TEST_KEY_ID, "alg": "RS256", "use": "sig"})
    jwks_client = PyJWKClient("https://keycloak.example.test/realms/test/protocol/openid-connect/certs")
    fetch_data = Mock(return_value={"keys": [public_jwk]})
    monkeypatch.setattr(jwks_client, "fetch_data", fetch_data)
    monkeypatch.setattr(authentication, "jwks_client", jwks_client)
    return fetch_data


@pytest.fixture
def access_token(signing_key: RSAPrivateKey) -> str:
    """Create a valid access token for authenticated API requests."""
    now = datetime.now(UTC)

    return jwt.encode(
        {
            "sub": "integration-test-user",
            "aud": authentication.KEYCLOAK_CLIENT_ID,
            "iss": authentication.KEYCLOAK_ISSUER,
            "iat": now,
            "exp": now + timedelta(minutes=5),
            "preferred_username": "integration-test-user",
        },
        signing_key,
        algorithm="RS256",
        headers={"kid": TEST_KEY_ID},
    )


@pytest_asyncio.fixture
async def client(api_app: FastAPI) -> AsyncIterator[AsyncClient]:
    """Provide an unauthenticated HTTP client."""
    async with AsyncClient(transport=ASGITransport(app=api_app), base_url=TEST_BASE_URL) as http_client:
        yield http_client


@pytest_asyncio.fixture
async def authenticated_client(api_app: FastAPI, access_token: str) -> AsyncIterator[AsyncClient]:
    """Provide an authenticated HTTP client."""
    async with AsyncClient(
        transport=ASGITransport(app=api_app),
        base_url=TEST_BASE_URL,
        headers={"Authorization": f"Bearer {access_token}"},
    ) as http_client:
        yield http_client
