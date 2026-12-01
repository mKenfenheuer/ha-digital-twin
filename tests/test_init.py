"""Tests for setup, panel registration and the WebSocket API."""

from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.digital_twin.const import DOMAIN, PANEL_URL_PATH

LEVEL = {
    "id": "lvl_1",
    "name": "Ground floor",
    "kind": "floor",
    "elements": [
        {"id": "wall_1", "type": "wall", "x1": 0, "y1": 0, "x2": 500, "y2": 0},
        {"id": "pv_1", "type": "pv", "points": [[0, 0], [100, 0], [100, 100]]},
    ],
}


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="Digital Twin", options={})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_config_flow_single_instance(hass: HomeAssistant) -> None:
    """The flow creates one entry and refuses a second one."""
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"],
        {"sidebar_title": "Twin", "sidebar_icon": "mdi:home", "require_admin": False},
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["options"]["sidebar_title"] == "Twin"
    await hass.async_block_till_done()

    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert result["type"] is FlowResultType.ABORT


async def test_panel_registered_and_removed(hass: HomeAssistant) -> None:
    """Setting up adds the sidebar panel; unloading removes it."""
    entry = await _setup(hass)
    panels = hass.data["frontend_panels"]
    assert PANEL_URL_PATH in panels
    panel = panels[PANEL_URL_PATH]
    assert panel.sidebar_title == "Digital Twin"
    assert panel.config["_panel_custom"]["name"] == "digital-twin-panel"
    assert panel.config["_panel_custom"]["module_url"].startswith("/digital_twin_static/")

    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert PANEL_URL_PATH not in hass.data["frontend_panels"]


async def test_static_files_served(hass: HomeAssistant, hass_client) -> None:
    """The panel module is reachable over HTTP."""
    await _setup(hass)
    client = await hass_client()
    resp = await client.get("/digital_twin_static/digital-twin-panel.js")
    assert resp.status == 200
    assert "customElements.define" in await resp.text()


async def test_websocket_get_save_and_conflict(hass: HomeAssistant, hass_ws_client) -> None:
    """Layouts round-trip, revisions increase and stale saves are refused."""
    await _setup(hass)
    client = await hass_ws_client(hass)

    await client.send_json_auto_id({"type": "digital_twin/get"})
    msg = await client.receive_json()
    assert msg["success"]
    assert msg["result"]["levels"] == []
    assert msg["result"]["revision"] == 0

    await client.send_json_auto_id({"type": "digital_twin/subscribe"})
    sub = await client.receive_json()
    assert sub["success"]

    await client.send_json_auto_id(
        {"type": "digital_twin/save", "config": {"levels": [LEVEL]}, "revision": 0}
    )
    msg = await client.receive_json()
    # The subscription event and the result can arrive in either order.
    msgs = [msg, await client.receive_json()]
    result = next(m for m in msgs if m["type"] == "result")
    event = next(m for m in msgs if m["type"] == "event")
    assert result["success"]
    assert result["result"]["revision"] == 1
    assert event["event"] == {"revision": 1}

    await client.send_json_auto_id({"type": "digital_twin/get"})
    msg = await client.receive_json()
    assert msg["result"]["levels"][0]["elements"][1]["type"] == "pv"
    assert msg["result"]["settings"]["grid"] == 10

    # Saving on top of an old revision is a conflict ...
    await client.send_json_auto_id(
        {"type": "digital_twin/save", "config": {"levels": []}, "revision": 0}
    )
    msg = await client.receive_json()
    assert not msg["success"]
    assert msg["error"]["code"] == "conflict"

    # ... unless forced.
    await client.send_json_auto_id(
        {"type": "digital_twin/save", "config": {"levels": []}, "revision": 0, "force": True}
    )
    msgs = [await client.receive_json(), await client.receive_json()]
    result = next(m for m in msgs if m["type"] == "result")
    assert result["result"]["revision"] == 2


async def test_websocket_rejects_invalid_layout(hass: HomeAssistant, hass_ws_client) -> None:
    """Unknown element types are refused."""
    await _setup(hass)
    client = await hass_ws_client(hass)
    bad = {**LEVEL, "elements": [{"id": "x", "type": "spaceship"}]}
    await client.send_json_auto_id({"type": "digital_twin/save", "config": {"levels": [bad]}})
    msg = await client.receive_json()
    assert not msg["success"]
    assert msg["error"]["code"] == "invalid_format"


async def test_save_requires_admin(
    hass: HomeAssistant, hass_ws_client, hass_read_only_access_token
) -> None:
    """Only administrators can change the layout; everyone can read it."""
    await _setup(hass)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": "digital_twin/get"})
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "digital_twin/save", "config": {"levels": []}})
    msg = await client.receive_json()
    assert not msg["success"]
    assert msg["error"]["code"] == "unauthorized"


async def test_layout_persists(hass: HomeAssistant, hass_ws_client, hass_storage) -> None:
    """Saved layouts are written to .storage/digital_twin."""
    await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "digital_twin/save", "config": {"levels": [LEVEL]}})
    await client.receive_json()
    await hass.async_block_till_done()
    assert hass_storage[DOMAIN]["data"]["levels"][0]["name"] == "Ground floor"


async def test_card_module_loaded_on_dashboards(hass: HomeAssistant, hass_client) -> None:
    """The dashboard card is added as an extra frontend module and served."""
    from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL

    entry = await _setup(hass)
    urls = hass.data[DATA_EXTRA_MODULE_URL].urls
    assert any(u.startswith("/digital_twin_static/") and u.endswith("/digital-twin-card.js") for u in urls)
    client = await hass_client()
    resp = await client.get("/digital_twin_static/digital-twin-card.js")
    assert resp.status == 200
    assert "digital-twin-card" in await resp.text()

    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert not any("digital-twin-card.js" in u for u in hass.data[DATA_EXTRA_MODULE_URL].urls)


def test_backend_accepts_every_frontend_element_type() -> None:
    """Every element type the editor can create passes the storage schema."""
    import re
    from pathlib import Path

    from custom_components.digital_twin.store import ELEMENT_SCHEMA

    model = (
        Path(__file__).parent.parent / "custom_components/digital_twin/frontend/model.js"
    ).read_text(encoding="utf-8")
    block = model.split("ELEMENT_DEFAULTS = {", 1)[1].split("\n};", 1)[0]
    types = re.findall(r"^  ([a-z_]+): ", block, re.M)
    assert "column" in types and "wall" in types
    for t in types:
        ELEMENT_SCHEMA({"id": f"{t}_1", "type": t})


async def test_frontend_served_under_versioned_path(hass: HomeAssistant, hass_client) -> None:
    """Panel and modules it imports share a path that changes with every version."""
    from custom_components.digital_twin.const import VERSION

    entry = await _setup(hass)
    panel = hass.data["frontend_panels"][PANEL_URL_PATH]
    url = panel.config["_panel_custom"]["module_url"]
    assert url == f"/digital_twin_static/{VERSION}/digital-twin-panel.js"
    client = await hass_client()
    for name in ("digital-twin-panel.js", "render3d.js", "vendor/three.js"):
        resp = await client.get(f"/digital_twin_static/{VERSION}/{name}")
        assert resp.status == 200, name
    assert entry
