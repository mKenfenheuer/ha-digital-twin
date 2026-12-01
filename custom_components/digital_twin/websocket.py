"""WebSocket API used by the Digital Twin panel."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)

from .const import DOMAIN, SIGNAL_UPDATED
from .store import ConflictError, TwinStore


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register all WebSocket commands."""
    websocket_api.async_register_command(hass, ws_get)
    websocket_api.async_register_command(hass, ws_save)
    websocket_api.async_register_command(hass, ws_subscribe)


def _store(hass: HomeAssistant) -> TwinStore:
    return hass.data[DOMAIN]["store"]


@websocket_api.websocket_command({vol.Required("type"): "digital_twin/get"})
@callback
def ws_get(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Return the stored layout."""
    connection.send_result(msg["id"], _store(hass).data)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "digital_twin/save",
        vol.Required("config"): dict,
        vol.Optional("revision"): vol.Any(int, None),
        vol.Optional("force", default=False): bool,
    }
)
@websocket_api.async_response
async def ws_save(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Validate and store a layout."""
    try:
        data = await _store(hass).async_save(
            msg["config"], msg.get("revision"), msg["force"]
        )
    except ConflictError as err:
        connection.send_error(msg["id"], "conflict", str(err))
        return
    except vol.Invalid as err:
        connection.send_error(msg["id"], "invalid_format", str(err))
        return
    async_dispatcher_send(hass, SIGNAL_UPDATED, data["revision"])
    connection.send_result(msg["id"], {"revision": data["revision"]})


@websocket_api.websocket_command({vol.Required("type"): "digital_twin/subscribe"})
@callback
def ws_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Notify the client whenever the layout was saved."""

    @callback
    def forward(revision: int) -> None:
        connection.send_message(
            websocket_api.event_message(msg["id"], {"revision": revision})
        )

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, SIGNAL_UPDATED, forward
    )
    connection.send_result(msg["id"])
