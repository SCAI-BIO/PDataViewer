import pytest
from pydantic import ValidationError

from pdataviewer.api.config import Settings


@pytest.fixture
def settings_factory():
    def create(**overrides):
        values = {
            "POSTGRES_USER": "test_user",
            "POSTGRES_PASSWORD": "synthetic@password:/",
            "POSTGRES_HOST": "localhost",
            "POSTGRES_PORT": 5433,
            "POSTGRES_DB": "pdataviewer_test",
            "KEYCLOAK_URL": "https://identity.example.test",
            "KEYCLOAK_REALM": "test-realm",
            "KEYCLOAK_CLIENT_ID": "test-api",
            "ALLOWED_ORIGINS": ["http://localhost:5173"],
        }

        return Settings(_env_file=None, **(values | overrides))  # pyright: ignore[reportCallIssue]

    return create


def test_database_url_preserves_password_and_connection_parameters(settings_factory):
    url = settings_factory().database_url

    assert url.drivername == "postgresql+psycopg"
    assert url.username == "test_user"
    assert url.password == "synthetic@password:/"
    assert url.host == "localhost"
    assert url.database == "pdataviewer_test"
    assert "synthetic" not in str(url)


def test_keycloak_urls_are_normalized(settings_factory):
    settings = settings_factory(KEYCLOAK_URL=" https://identity.example.test/ ", KEYCLOAK_REALM=" test-realm ")

    assert settings.keycloak_issuer == "https://identity.example.test/realms/test-realm"
    assert settings.keycloak_certs_url == f"{settings.keycloak_issuer}/protocol/openid-connect/certs"


def test_allowed_origins_are_normalized_and_deduplicated(settings_factory):
    settings = settings_factory(
        ALLOWED_ORIGINS=[" http://localhost:5173/ ", "http://localhost:5173", "https://example.test"]
    )

    assert settings.allowed_origins == ["http://localhost:5173", "https://example.test"]


@pytest.mark.parametrize(
    "origins",
    [
        [],
        ["*"],
        ["example.test"],
        ["ftp://example.test"],
        ["https://example.test/path"],
        ["https://example.test?q=1"],
        ["https://example.test#fragment"],
    ],
)
def test_invalid_allowed_origins_are_rejected(settings_factory, origins):
    with pytest.raises(ValidationError, match="ALLOWED_ORIGINS"):
        settings_factory(ALLOWED_ORIGINS=origins)


@pytest.mark.parametrize("port", [0, 65536])
def test_invalid_postgres_ports_are_rejected(settings_factory, port):
    with pytest.raises(ValidationError, match="POSTGRES_PORT"):
        settings_factory(POSTGRES_PORT=port)


@pytest.mark.parametrize("url", ["", "ftp://example.test", "identity.example.test"])
def test_invalid_keycloak_urls_are_rejected(settings_factory, url):
    with pytest.raises(ValidationError, match="KEYCLOAK_URL"):
        settings_factory(KEYCLOAK_URL=url)


@pytest.mark.parametrize(
    "field", ["POSTGRES_USER", "POSTGRES_HOST", "POSTGRES_DB", "KEYCLOAK_REALM", "KEYCLOAK_CLIENT_ID"]
)
def test_blank_required_settings_are_rejected(settings_factory, field):
    with pytest.raises(ValidationError, match=field):
        settings_factory(**{field: " "})


def test_settings_load_environment_variables(monkeypatch):
    monkeypatch.setenv("POSTGRES_PORT", "5433")
    monkeypatch.setenv("KEYCLOAK_URL", "https://identity.example.test/")
    monkeypatch.setenv("ALLOWED_ORIGINS", '["http://localhost:5173"]')

    settings = Settings(_env_file=None)  # pyright: ignore[reportCallIssue]

    assert settings.postgres_port == 5433
    assert settings.keycloak_url == "https://identity.example.test"
    assert settings.allowed_origins == ["http://localhost:5173"]
