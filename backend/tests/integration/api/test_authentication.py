from time import time
from unittest.mock import Mock

import jwt
import pytest
import pytest_asyncio
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey, generate_private_key
from httpx import AsyncClient
from jwt.exceptions import PyJWKClientConnectionError
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.api.dependencies import authentication
from pdataviewer.database.models import Cohort

IMPORT_ENDPOINT = "/database/import"
DELETE_ENDPOINT = "/database/delete"
INVALID_CREDENTIALS = "Could not validate credentials"

METADATA_CSV = (
    b"cohort,participants,healthyControls,prodromalPatients,pdPatients,"
    b"longitudinalPatients,followUpInterval,location,doi,link,color\n"
    b"Study B,2,1,0,1,2,12 months,Germany,10.0000/example,"
    b"https://example.test,#654321\n"
)

type TokenClaims = dict[str, str | int | list[str]]


@pytest_asyncio.fixture
async def seeded_cohort(db_session: AsyncSession) -> None:
    db_session.add(Cohort(name="Study A", color="#123456"))
    await db_session.commit()


@pytest.fixture
def claims() -> TokenClaims:
    now = int(time())

    return {
        "sub": "integration-test-user",
        "iss": authentication.KEYCLOAK_ISSUER,
        "aud": authentication.KEYCLOAK_CLIENT_ID,
        "iat": now,
        "exp": now + 3600,
    }


@pytest.fixture
def token_key_id(access_token: str) -> str:
    key_id = jwt.get_unverified_header(access_token)["kid"]

    assert isinstance(key_id, str)

    return key_id


async def assert_protected_endpoints_reject_credentials(
    client: AsyncClient, authorization: str | None, *, expected_detail: str | None = None
) -> None:
    headers = {"Authorization": authorization} if authorization is not None else {}

    import_response = await client.post(
        IMPORT_ENDPOINT,
        params={"upload_type": "metadata"},
        files={"file": ("metadata.csv", METADATA_CSV, "text/csv")},
        headers=headers,
    )

    assert import_response.status_code == 401

    delete_response = await client.delete(DELETE_ENDPOINT, headers=headers)

    assert delete_response.status_code == 401

    for response in (import_response, delete_response):
        assert response.headers["www-authenticate"] == "Bearer"

        detail = response.json()["detail"]

        assert isinstance(detail, str)

        if expected_detail is not None:
            assert detail == expected_detail

    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == ["Study A"]


@pytest.mark.parametrize(
    ("authorization", "expected_detail"),
    [
        pytest.param(None, None, id="missing-header"),
        pytest.param("Basic dGVzdDp0ZXN0", None, id="unsupported-scheme"),
        pytest.param("Bearer", INVALID_CREDENTIALS, id="empty-bearer-token"),
        pytest.param("Bearer not-a-valid-jwt", INVALID_CREDENTIALS, id="malformed-jwt"),
    ],
)
async def test_protected_endpoints_reject_invalid_authorization_headers(
    client: AsyncClient, seeded_cohort: None, authorization: str | None, expected_detail: str | None
) -> None:
    await assert_protected_endpoints_reject_credentials(client, authorization, expected_detail=expected_detail)


@pytest.mark.parametrize("claim", ["exp", "aud", "nbf"])
async def test_protected_endpoints_reject_invalid_token_claims(
    client: AsyncClient,
    seeded_cohort: None,
    signing_key: RSAPrivateKey,
    token_key_id: str,
    claims: TokenClaims,
    claim: str,
) -> None:
    invalid_values: dict[str, str | int] = {
        "exp": 0,
        "aud": f"{authentication.KEYCLOAK_CLIENT_ID}-invalid",
        "nbf": int(time()) + 1800,
    }

    claims[claim] = invalid_values[claim]
    token = jwt.encode(claims, signing_key, algorithm="RS256", headers={"kid": token_key_id})
    await assert_protected_endpoints_reject_credentials(client, f"Bearer {token}", expected_detail=INVALID_CREDENTIALS)


@pytest.mark.parametrize("claim", ["exp", "aud"])
async def test_protected_endpoints_reject_missing_required_claims(
    client: AsyncClient,
    seeded_cohort: None,
    signing_key: RSAPrivateKey,
    token_key_id: str,
    claims: TokenClaims,
    claim: str,
) -> None:
    del claims[claim]
    token = jwt.encode(claims, signing_key, algorithm="RS256", headers={"kid": token_key_id})
    await assert_protected_endpoints_reject_credentials(client, f"Bearer {token}", expected_detail=INVALID_CREDENTIALS)


@pytest.mark.parametrize(
    ("algorithm", "use_unrelated_key"),
    [pytest.param("RS256", True, id="invalid-signature"), pytest.param("RS384", False, id="unsupported-algorithm")],
)
async def test_protected_endpoints_reject_invalid_signatures_or_algorithms(
    client: AsyncClient,
    seeded_cohort: None,
    signing_key: RSAPrivateKey,
    token_key_id: str,
    claims: TokenClaims,
    algorithm: str,
    use_unrelated_key: bool,
) -> None:
    key = generate_private_key(public_exponent=65537, key_size=2048) if use_unrelated_key else signing_key
    token = jwt.encode(claims, key, algorithm=algorithm, headers={"kid": token_key_id})
    await assert_protected_endpoints_reject_credentials(client, f"Bearer {token}", expected_detail=INVALID_CREDENTIALS)


@pytest.mark.parametrize(
    "include_unknown_key_id", [pytest.param(True, id="unknown-kid"), pytest.param(False, id="missing-kid")]
)
async def test_protected_endpoints_reject_invalid_signing_key_identifiers(
    client: AsyncClient,
    seeded_cohort: None,
    signing_key: RSAPrivateKey,
    token_key_id: str,
    claims: TokenClaims,
    include_unknown_key_id: bool,
) -> None:
    headers = {"kid": f"{token_key_id}-unknown"} if include_unknown_key_id else {}
    token = jwt.encode(claims, signing_key, algorithm="RS256", headers=headers)
    await assert_protected_endpoints_reject_credentials(client, f"Bearer {token}", expected_detail=INVALID_CREDENTIALS)


async def test_protected_endpoints_handle_jwks_connection_failure(
    client: AsyncClient, seeded_cohort: None, access_token: str, offline_jwks: Mock
) -> None:
    offline_jwks.side_effect = PyJWKClientConnectionError("Unable to retrieve JWKS")
    await assert_protected_endpoints_reject_credentials(
        client, f"Bearer {access_token}", expected_detail=INVALID_CREDENTIALS
    )
    offline_jwks.assert_called()


async def test_protected_endpoints_accept_valid_token_with_multiple_audiences(
    client: AsyncClient, seeded_cohort: None, signing_key: RSAPrivateKey, token_key_id: str, claims: TokenClaims
) -> None:
    claims["aud"] = [f"{authentication.KEYCLOAK_CLIENT_ID}-other", authentication.KEYCLOAK_CLIENT_ID]
    token = jwt.encode(claims, signing_key, algorithm="RS256", headers={"kid": token_key_id})
    headers = {"Authorization": f"bearer {token}"}

    response = await client.post(
        IMPORT_ENDPOINT,
        params={"upload_type": "metadata"},
        files={"file": ("metadata.csv", METADATA_CSV, "text/csv")},
        headers=headers,
    )

    assert response.status_code == 202

    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == ["Study A", "Study B"]

    response = await client.delete(DELETE_ENDPOINT, headers=headers)

    assert response.status_code == 200

    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == []


async def test_public_endpoints_do_not_require_token_validation(
    client: AsyncClient, seeded_cohort: None, offline_jwks: Mock
) -> None:
    for headers in ({}, {"Authorization": "Bearer not-a-valid-jwt"}):
        response = await client.get("/cohorts/", headers=headers)

        assert response.status_code == 200
        assert response.json() == ["Study A"]

    offline_jwks.assert_not_called()
