"""The older tests cover the whole app, so they run with every feature on
(``teamapp/features.py``). A test of the first version clears it itself."""
import pytest


@pytest.fixture(autouse=True)
def _full_features(monkeypatch):
    monkeypatch.setenv("TEAM_MODE_FULL", "1")
