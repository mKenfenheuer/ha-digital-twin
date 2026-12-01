"""Persistent storage for the digital twin layout."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

import voluptuous as vol

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import STORAGE_KEY, STORAGE_VERSION

DEFAULT_SETTINGS: dict[str, Any] = {
    "grid": 10,
    "temp_min": 16,
    "temp_max": 26,
    "humidity_min": 30,
    "humidity_max": 70,
}

LEVEL_KINDS = ("floor", "basement", "attic", "roof", "garage", "garden", "other")

ELEMENT_SCHEMA = vol.Schema(
    {
        vol.Required("id"): str,
        vol.Required("type"): vol.In(
            (
                "wall",
                "room",
                "door",
                "window",
                "device",
                "shape",
                "tree",
                "column",
                "roof",
                "label",
                "pv",
                "line",
            )
        ),
    },
    extra=vol.ALLOW_EXTRA,
)

LEVEL_SCHEMA = vol.Schema(
    {
        vol.Required("id"): str,
        vol.Required("name"): str,
        vol.Optional("kind", default="floor"): vol.In(LEVEL_KINDS),
        vol.Optional("elements", default=list): [ELEMENT_SCHEMA],
    },
    extra=vol.ALLOW_EXTRA,
)

CONFIG_SCHEMA = vol.Schema(
    {
        vol.Optional("settings", default=dict): dict,
        vol.Optional("levels", default=list): [LEVEL_SCHEMA],
    },
    extra=vol.ALLOW_EXTRA,
)


def default_config() -> dict[str, Any]:
    """Return an empty layout."""
    return {"revision": 0, "settings": deepcopy(DEFAULT_SETTINGS), "levels": []}


class ConflictError(Exception):
    """Raised when a client saves on top of a stale revision."""


class TwinStore:
    """Load and save the layout in .storage/digital_twin."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self.data: dict[str, Any] = default_config()

    async def async_load(self) -> None:
        """Load the stored layout, falling back to an empty one."""
        stored = await self._store.async_load()
        if stored:
            self.data = {**default_config(), **stored}
            self.data["settings"] = {**DEFAULT_SETTINGS, **stored.get("settings", {})}

    async def async_save(
        self, config: dict[str, Any], revision: int | None, force: bool
    ) -> dict[str, Any]:
        """Validate and persist a layout. Returns the stored data."""
        current = self.data.get("revision", 0)
        if not force and revision is not None and revision != current:
            raise ConflictError(
                f"Layout was changed elsewhere (revision {current}, you edited {revision})"
            )
        validated = CONFIG_SCHEMA(deepcopy(config))
        validated["settings"] = {**DEFAULT_SETTINGS, **validated.get("settings", {})}
        validated["revision"] = current + 1
        self.data = validated
        await self._store.async_save(self.data)
        return self.data
