// Unit tests of the BLE-Loc layer logic (frontend/bleloc.js).
// Run with: node --test tests/frontend/*.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  bleDevicesOnStorey,
  blelocIcon,
  blelocLayerSvg,
  placeBleDevices,
  subscribeBleloc,
  unsubscribeBleloc,
} from "../../custom_components/digital_twin/frontend/bleloc.js";
import * as I from "../../custom_components/digital_twin/frontend/icons.js";

const level = (id, kind, elevation) => ({ id, kind, name: id, elevation, height: 260, elements: [] });
const LEVELS = [
  level("garden", "garden", -5),
  level("ground", "floor", 0),
  level("garage", "garage", 0),
  level("upper", "floor", 290),
  level("roof", "roof", 580),
];
const dev = (id, level_id, extra = {}) => ({
  id,
  name: id,
  icon: "mdi:cellphone",
  person: null,
  entity_id: `device_tracker.ble_loc_${id}`,
  level_id,
  x: 100,
  y: 200,
  accuracy: 140,
  room: null,
  kind: "phone",
  stale: false,
  ...extra,
});

test("devices with an unknown level or without coordinates are skipped", () => {
  const placed = placeBleDevices(
    [dev("a", "ground"), dev("b", "nowhere"), dev("c", "upper", { x: null }), dev("d", "upper", { y: "n/a" }), null, dev("a", "upper")],
    LEVELS
  );
  assert.deepEqual(
    placed.map((d) => d.id),
    ["a"]
  );
  assert.equal(placed[0].level.id, "ground");
});

test("no levels or no list: nothing to place", () => {
  assert.deepEqual(placeBleDevices([dev("a", "ground")], []), []);
  assert.deepEqual(placeBleDevices(undefined, LEVELS), []);
});

test("garden, ground floor and garage share a storey; the upper floor has its own", () => {
  const placed = placeBleDevices([dev("g", "garden"), dev("e", "ground"), dev("c", "garage"), dev("u", "upper")], LEVELS);
  const ids = (lvl) => bleDevicesOnStorey(placed, LEVELS.find((l) => l.id === lvl), LEVELS).map((d) => d.id);
  assert.deepEqual(ids("ground"), ["g", "e", "c"]);
  assert.deepEqual(ids("garden"), ["g", "e", "c"]);
  assert.deepEqual(ids("upper"), ["u"]);
  assert.deepEqual(ids("roof"), []);
});

test("levels more than 50 cm apart are different storeys", () => {
  const levels = [level("a", "floor", 0), level("b", "other", 50), level("c", "other", 51)];
  const placed = placeBleDevices([dev("x", "a"), dev("y", "b"), dev("z", "c")], levels);
  assert.deepEqual(bleDevicesOnStorey(placed, levels[0], levels).map((d) => d.id), ["x", "y"]);
  assert.deepEqual(bleDevicesOnStorey(placed, levels[2], levels).map((d) => d.id), ["z"]);
});

test("values are cleaned up", () => {
  const [d] = placeBleDevices([dev("a", "ground", { x: "512.3", accuracy: -3, entity_id: "", stale: 1 })], LEVELS);
  assert.equal(d.x, 512.3);
  assert.equal(d.accuracy, 0);
  assert.equal(d.entity_id, null);
  assert.equal(d.stale, true);
});

test("icons: the MDI icon when bundled, else one for the kind", () => {
  assert.equal(blelocIcon({ icon: "mdi:cellphone" }), I.mdiCellphone);
  assert.equal(blelocIcon({ icon: "mdi:watch-variant" }), I.mdiWatchVariant);
  assert.equal(blelocIcon({ icon: "mdi:not-bundled", kind: "watch" }), I.mdiWatchVariant);
  assert.equal(blelocIcon({ icon: "hass:thing", kind: "tag" }), I.mdiTagOutline);
  assert.equal(blelocIcon({ kind: "something" }), I.mdiBluetooth);
});

test("plan layer: marker per device, accuracy circle only with an accuracy, names escaped", () => {
  const placed = placeBleDevices(
    [dev("a", "ground", { name: "<Max>" }), dev("b", "ground", { accuracy: 0, stale: true, entity_id: null })],
    LEVELS
  );
  const svg = blelocLayerSvg(placed, 2);
  assert.equal((svg.match(/class="dt-ble[ "]/g) || []).length, 2);
  assert.equal((svg.match(/class="dt-ble-acc[ "]/g) || []).length, 1);
  assert.ok(svg.includes('data-ble-entity="device_tracker.ble_loc_a"'));
  assert.ok(svg.includes('class="dt-ble stale"'));
  assert.ok(svg.includes("&lt;Max&gt;"));
  assert.ok(!svg.includes("<Max>"));
  assert.ok(svg.includes("translate(100px,200px)"));
});

test("subscription: devices are passed on", async () => {
  let cb;
  const hass = {
    connection: {
      subscribeMessage: async (fn, msg) => {
        assert.deepEqual(msg, { type: "bleloc/twin/subscribe" });
        cb = fn;
        return () => {};
      },
    },
  };
  const got = [];
  const unsub = await subscribeBleloc(hass, (d) => got.push(d));
  assert.equal(typeof unsub, "function");
  cb({ devices: [dev("a", "ground")] });
  cb({ nothing: true });
  assert.equal(got[0].length, 1);
  assert.deepEqual(got[1], []);
});

test("subscription: an unknown command (no BLE-Loc) gives null, without logging", async () => {
  const logged = [];
  const orig = { error: console.error, warn: console.warn, log: console.log };
  console.error = console.warn = console.log = (...a) => logged.push(a);
  try {
    const hass = {
      connection: {
        subscribeMessage: async () => {
          throw { code: "unknown_command", message: "Unknown command." };
        },
      },
    };
    assert.equal(await subscribeBleloc(hass, () => {}), null);
    assert.equal(await subscribeBleloc({}, () => {}), null);
    assert.equal(await subscribeBleloc(null, () => {}), null);
  } finally {
    Object.assign(console, orig);
  }
  assert.deepEqual(logged, []);
});

test("unsubscribing never throws, even when the connection is gone", async () => {
  unsubscribeBleloc(null);
  unsubscribeBleloc(() => {
    throw new Error("closed");
  });
  unsubscribeBleloc(() => Promise.reject(new Error("closed")));
  await new Promise((r) => setTimeout(r, 10));
});
