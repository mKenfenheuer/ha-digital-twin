"""Diagnostics for the Digital Twin integration."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN


async def async_get_config_entry_diagnostics(
    hass: HomeAssistant, entry: ConfigEntry
) -> dict[str, Any]:
    """Return the stored layout with element counts per level."""
    data = hass.data[DOMAIN]["store"].data
    return {
        "revision": data.get("revision"),
        "settings": data.get("settings"),
        "levels": [
            {
                "name": level.get("name"),
                "kind": level.get("kind"),
                "elements": len(level.get("elements", [])),
            }
            for level in data.get("levels", [])
        ],
    }
