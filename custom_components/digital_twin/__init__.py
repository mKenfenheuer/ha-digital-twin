"""Digital Twin: draw your home and watch it live in a sidebar panel."""

from __future__ import annotations

from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from . import websocket
from .const import (
    CONF_REQUIRE_ADMIN,
    CONF_SIDEBAR_ICON,
    CONF_SIDEBAR_TITLE,
    DEFAULT_REQUIRE_ADMIN,
    DEFAULT_SIDEBAR_ICON,
    DEFAULT_SIDEBAR_TITLE,
    DOMAIN,
    PANEL_COMPONENT,
    PANEL_URL_PATH,
    STATIC_URL,
    VERSION,
)
from .store import TwinStore

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

FRONTEND_DIR = Path(__file__).parent / "frontend"
# The version is part of the path, not only a query: the modules import each other
# by relative paths (./render3d.js), so after an update every file has a new URL
# and browsers cannot keep using old copies from their cache.
VERSIONED_URL = f"{STATIC_URL}/{VERSION}"
CARD_URL = f"{VERSIONED_URL}/digital-twin-card.js"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up storage, the WebSocket API and the static files once."""
    store = TwinStore(hass)
    await store.async_load()
    hass.data[DOMAIN] = {"store": store}

    websocket.async_register(hass)

    # Caching is off so that edits to the module files are picked up after an
    # update without users having to clear their browser cache.
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(VERSIONED_URL, str(FRONTEND_DIR), True),
            StaticPathConfig(STATIC_URL, str(FRONTEND_DIR), False),
        ]
    )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Add the sidebar panel."""
    options = entry.options
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL_PATH,
        webcomponent_name=PANEL_COMPONENT,
        sidebar_title=options.get(CONF_SIDEBAR_TITLE, DEFAULT_SIDEBAR_TITLE),
        sidebar_icon=options.get(CONF_SIDEBAR_ICON, DEFAULT_SIDEBAR_ICON),
        module_url=f"{VERSIONED_URL}/digital-twin-panel.js",
        require_admin=options.get(CONF_REQUIRE_ADMIN, DEFAULT_REQUIRE_ADMIN),
        config={"version": VERSION},
    )
    # The dashboard card: loaded on every dashboard, so "custom:digital-twin-card" works.
    frontend.add_extra_js_url(hass, CARD_URL)
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove the sidebar panel."""
    frontend.async_remove_panel(hass, PANEL_URL_PATH)
    frontend.remove_extra_js_url(hass, CARD_URL)
    return True


async def _async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Re-register the panel with the new title, icon or permission."""
    await hass.config_entries.async_reload(entry.entry_id)
