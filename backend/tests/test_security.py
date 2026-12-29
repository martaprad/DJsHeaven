from uuid import uuid4

import jwt
import pytest

from app.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)


def test_argon2id_hashes_with_unique_salts_and_verifies() -> None:
    password = "SuperSecretY2KPassword!"
    hash_1 = hash_password(password)
    hash_2 = hash_password(password)

    assert hash_1.startswith("$argon2id$")
    assert hash_1 != hash_2  # Salt aleatorio distinto en cada llamada
    assert verify_password(password, hash_1) is True
    assert verify_password("wrong-password", hash_1) is False
    assert verify_password(password, "not-a-valid-hash") is False


def test_jwt_create_decode_and_reject_tampered_token() -> None:
    uid = uuid4()
    token = create_access_token(uid, "marta_dj")
    decoded = decode_access_token(token)

    assert decoded["sub"] == str(uid)
    assert decoded["username"] == "marta_dj"

    tampered = token[:-4] + "XXXX"
    with pytest.raises(jwt.PyJWTError):
        decode_access_token(tampered)
