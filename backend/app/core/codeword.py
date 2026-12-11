"""Server-side salted hashlib.scrypt helpers with constant-time comparison."""

from __future__ import annotations

import hashlib
import hmac
import secrets

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32


def normalize_codeword(raw: str) -> str:
    """Trim whitespace and normalize case before hashing/comparing."""
    return " ".join(raw.strip().lower().split())


def hash_codeword(raw: str) -> tuple[str, str]:
    """Return `(salt_hex, scrypt_hash_hex)` using a random 16-byte salt."""
    normalized = normalize_codeword(raw)
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        normalized.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    )
    return salt.hex(), digest.hex()


def verify_codeword_hash(attempt: str, salt_hex: str, expected_hash_hex: str) -> bool:
    """Verify `attempt` against stored salt+scrypt hash using constant-time compare."""
    normalized = normalize_codeword(attempt)
    if not normalized:
        return False
    salt = bytes.fromhex(salt_hex)
    expected = bytes.fromhex(expected_hash_hex)
    computed = hashlib.scrypt(
        normalized.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    )
    return hmac.compare_digest(computed, expected)
