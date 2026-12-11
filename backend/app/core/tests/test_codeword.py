"""Tests for server-side salted scrypt code word endpoints."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel

from app.core.codeword import hash_codeword, verify_codeword_hash
from app.main import app
from app.shared.db import get_session


def test_scrypt_salted_hash_and_constant_time_verify() -> None:
    salt1, hash1 = hash_codeword("Lotus-99")
    salt2, hash2 = hash_codeword("Lotus-99")
    assert salt1 != salt2
    assert hash1 != hash2
    assert verify_codeword_hash("  lotus-99 ", salt1, hash1) is True
    assert verify_codeword_hash("wrong-word", salt1, hash1) is False
    assert verify_codeword_hash("", salt1, hash1) is False


@pytest.fixture()
def client() -> TestClient:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    def _override_session():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = _override_session
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def test_codeword_api_lifecycle_never_leaks_secret(client: TestClient) -> None:
    status0 = client.get("/api/core/codeword/status")
    assert status0.status_code == 200
    assert status0.json()["configured"] is False

    # Unconfigured verify returns not_configured (no hardcoded default leaked)
    unconf = client.post("/api/core/codeword/verify", json={"answer_text": "mango-42"})
    assert unconf.status_code == 200
    assert unconf.json() == {"result": "not_configured", "configured": False}

    # Short/empty rejected
    bad = client.post("/api/core/codeword", json={"codeword": "  "})
    assert bad.status_code == 400

    # Set code word
    saved = client.post("/api/core/codeword", json={"codeword": "Lotus-99"})
    assert saved.status_code == 200
    assert saved.json()["configured"] is True
    assert "Lotus-99" not in saved.text
    assert "lotus" not in saved.text.lower()

    # Empty attempt rejected
    empty_verify = client.post("/api/core/codeword/verify", json={"answer_text": "   "})
    assert empty_verify.status_code == 400

    # Match / mismatch / refused
    ok = client.post("/api/core/codeword/verify", json={"answer_text": "lotus-99"})
    assert ok.status_code == 200
    assert ok.json() == {"result": "match", "configured": True}

    wrong = client.post("/api/core/codeword/verify", json={"answer_text": "mango-42"})
    assert wrong.status_code == 200
    assert wrong.json() == {"result": "mismatch", "configured": True}

    refused = client.post("/api/core/codeword/verify", json={"refused": True})
    assert refused.status_code == 200
    assert refused.json() == {"result": "refused", "configured": True}

    # Update code word -> old word immediately fails
    updated = client.post("/api/core/codeword", json={"codeword": "Banyan-77"})
    assert updated.status_code == 200
    old_check = client.post("/api/core/codeword/verify", json={"answer_text": "lotus-99"})
    assert old_check.json()["result"] == "mismatch"
    new_check = client.post("/api/core/codeword/verify", json={"answer_text": "Banyan-77"})
    assert new_check.json()["result"] == "match"
