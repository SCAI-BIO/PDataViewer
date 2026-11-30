from time import time
from types import SimpleNamespace
from unittest.mock import Mock

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException, status
from jwt.exceptions import PyJWKClientError

from pdataviewer.api.dependencies import authentication

CLIENT_ID = "pdataviewer-test"
ISSUER = "https://identity.example.test/realms/test-realm"


@pytest.fixture(scope="module")
def private_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture(autouse=True)
def signing_key_lookup(monkeypatch: pytest.MonkeyPatch, private_key: rsa.RSAPrivateKey) -> Mock:
    lookup = Mock(return_value=SimpleNamespace(key=private_key.public_key()))
    monkeypatch.setattr(authentication.jwks_client, "get_signing_key_from_jwt", lookup)
    monkeypatch.setattr(authentication, "KEYCLOAK_CLIENT_ID", CLIENT_ID)
    monkeypatch.setattr(authentication, "KEYCLOAK_ISSUER", ISSUER)
    return lookup


@pytest.fixture
def claims() -> dict[str, str | int]:
    return {"sub": "synthetic-user", "iss": ISSUER, "aud": CLIENT_ID, "exp": int(time()) + 3600}


def assert_unauthorized(token: str) -> None:
    with pytest.raises(HTTPException) as exc_info:
        authentication.get_current_user_payload(token)

    exception = exc_info.value

    assert exception.status_code == status.HTTP_401_UNAUTHORIZED
    assert exception.detail == "Could not validate credentials"
    assert exception.headers == {"WWW-Authenticate": "Bearer"}


def test_get_current_user_payload_accepts_valid_token(private_key, claims, signing_key_lookup):
    token = jwt.encode(claims, private_key, algorithm="RS256")
    result = authentication.get_current_user_payload(token)

    assert result == claims

    signing_key_lookup.assert_called_once_with(token)


@pytest.mark.parametrize(
    ("claim", "value"),
    [
        ("exp", 0),
        ("aud", "another-client"),
        pytest.param(
            "iss",
            "https://another-issuer.example.test",
            marks=pytest.mark.xfail(
                reason="Issuer verification temporarily disabled due to Keycloak configuration", strict=True
            ),
        ),
    ],
)
def test_get_current_user_payload_rejects_invalid_claims(private_key, claims, claim, value):
    claims[claim] = value
    token = jwt.encode(claims, private_key, algorithm="RS256")

    assert_unauthorized(token)


@pytest.mark.parametrize(
    "claim",
    [
        "exp",
        "aud",
        pytest.param(
            "iss",
            marks=pytest.mark.xfail(
                reason="Issuer verification temporarily disabled due to Keycloak configuration", strict=True
            ),
        ),
    ],
)
def test_get_current_user_payload_rejects_missing_claims(private_key, claims, claim):
    del claims[claim]
    token = jwt.encode(claims, private_key, algorithm="RS256")

    assert_unauthorized(token)


def test_get_current_user_payload_rejects_not_yet_valid_token(private_key, claims):
    claims["nbf"] = int(time()) + 1800
    token = jwt.encode(claims, private_key, algorithm="RS256")

    assert_unauthorized(token)


def test_get_current_user_payload_rejects_invalid_signature(claims):
    unrelated_private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    token = jwt.encode(claims, unrelated_private_key, algorithm="RS256")

    assert_unauthorized(token)


def test_get_current_user_payload_rejects_unsupported_algorithm(private_key, claims):
    token = jwt.encode(claims, private_key, algorithm="RS384")

    assert_unauthorized(token)


def test_get_current_user_payload_rejects_malformed_token():
    assert_unauthorized("not-a-valid-jwt")


def test_get_current_user_payload_handles_signing_key_lookup_failure(private_key, claims, signing_key_lookup):
    signing_key_lookup.side_effect = PyJWKClientError("Unable to find signing key")
    token = jwt.encode(claims, private_key, algorithm="RS256")

    assert_unauthorized(token)

    signing_key_lookup.assert_called_once_with(token)
