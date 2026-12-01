"""Constants for the Digital Twin integration."""

from __future__ import annotations

DOMAIN = "digital_twin"
# Keep in sync with manifest.json; used to bust the browser cache.
VERSION = "0.4.10"

STORAGE_KEY = DOMAIN
STORAGE_VERSION = 1

PANEL_URL_PATH = "digital-twin"
PANEL_COMPONENT = "digital-twin-panel"
STATIC_URL = "/digital_twin_static"

CONF_SIDEBAR_TITLE = "sidebar_title"
CONF_SIDEBAR_ICON = "sidebar_icon"
CONF_REQUIRE_ADMIN = "require_admin"

DEFAULT_SIDEBAR_TITLE = "Digital Twin"
DEFAULT_SIDEBAR_ICON = "mdi:home-floor-3"
DEFAULT_REQUIRE_ADMIN = False

SIGNAL_UPDATED = f"{DOMAIN}_updated"
