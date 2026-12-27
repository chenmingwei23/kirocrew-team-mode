"""The older tests cover the whole app, so they run with every feature on
(``teamapp/features.py``). A test of the first version clears it itself."""
import pytest


@pytest.fixture(autouse=True)
def _full_features(monkeypatch):
    monkeypatch.setenv("TEAM_MODE_FULL", "1")


@pytest.fixture(autouse=True)
def _fresh_remote_caches():
    """The sign-in and the rooms' kept facts are per process: each test starts without them."""
    from teamapp import croom, kf
    kf._who.clear()
    croom._facts.clear()
    yield
    kf._who.clear()
    croom._facts.clear()
