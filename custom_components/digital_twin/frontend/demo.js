// A demo house with two floors, roof, garage and garden. Entity ids are
// examples; replace them with your own in the editor.

import { DEFAULT_SETTINGS, newElement, newLevel } from "./model.js";

function builder(level) {
  const add = (type, props) => {
    const el = newElement(type, props);
    level.elements.push(el);
    return el;
  };
  return {
    add,
    wall: (x1, y1, x2, y2, thickness = 12) => add("wall", { x1, y1, x2, y2, thickness }),
    rect: (type, x1, y1, x2, y2, props = {}) =>
      add(type, {
        points: [
          [x1, y1],
          [x2, y1],
          [x2, y2],
          [x1, y2],
        ],
        ...props,
      }),
    door: (wall, offset, props = {}) => add("door", { wall: wall.id, offset, ...props }),
    window: (wall, offset, props = {}) => add("window", { wall: wall.id, offset, ...props }),
    device: (x, y, entity, props = {}) => add("device", { x, y, entity, ...props }),
  };
}

function shell(b, w, h) {
  return {
    top: b.wall(0, 0, w, 0, 30),
    right: b.wall(w, 0, w, h, 30),
    bottom: b.wall(w, h, 0, h, 30),
    left: b.wall(0, h, 0, 0, 30),
  };
}

export function buildDemo() {
  const garden = newLevel("garden", "Garden", -5);
  const ground = newLevel("floor", "Ground floor", 0);
  const upper = newLevel("floor", "Upper floor", 290);
  const roof = newLevel("roof", "Roof", 580);
  const garage = newLevel("garage", "Garage", 0);
  garage.height = 250;
  ground.underlay = garden.id;
  garage.underlay = garden.id;

  // ---------------------------------------------------------------- garden
  {
    const b = builder(garden);
    b.add("shape", { kind: "lawn", name: "Lawn", points: [[-450, -700], [2300, -700], [2300, 1400], [-450, 1400]] });
    b.rect("shape", -700, 1420, 2600, 1680, { kind: "driveway", name: "Street", color: "#6b7280" });
    b.rect("shape", -700, 1680, 2600, 1760, { kind: "path", name: "Sidewalk" });
    // Overhead power line along the street; the house connection runs up a pole.
    b.add("line", { kind: "electricity", overhead: true, points: [[-600, 1790], [400, 1790], [1400, 1790], [2400, 1790]], pole_height: 900 });
    b.rect("shape", 0, -320, 700, 0, { kind: "terrace", name: "Terrace" });
    b.rect("shape", 1250, 900, 1850, 1400, { kind: "driveway", name: "Driveway" });
    b.rect("shape", 500, 900, 620, 1400, { kind: "path", name: "Path" });
    b.rect("shape", 1300, -560, 1950, -220, { kind: "pool", name: "Pool" });
    b.rect("shape", 1300, -220, 1950, -120, { kind: "terrace", name: "Pool deck" });
    b.rect("shape", -450, 1330, 480, 1400, { kind: "hedge", name: "Hedge" });
    b.rect("shape", 760, -320, 1150, -200, { kind: "bed", name: "Flower bed" });
    b.add("tree", { x: -220, y: -450, r: 180 });
    b.add("tree", { x: 2120, y: -380, r: 150 });
    b.add("tree", { x: -250, y: 1100, r: 130 });
    b.add("tree", { x: 2120, y: 1150, r: 110 });
    b.device(320, -520, "switch.garden_sprinkler", { visual: "sprinkler", radius: 260 });
    b.device(900, -150, "light.garden", { radius: 260 });
    b.device(1960, -120, "sensor.pool_temperature", { visual: "sensor" });
    // House connections from the street, underground.
    b.add("line", { kind: "electricity", points: [[1400, 1790], [1290, 1600], [1290, 880]], entity: "sensor.grid_power", max: 6000, z: -60 });
    // Gas and water mains under the street; the house lines branch off them.
    b.add("line", { kind: "gas", points: [[-700, 1520], [2600, 1520]], z: -100, width: 14 });
    b.add("line", { kind: "water", points: [[-700, 1580], [2600, 1580]], z: -120, width: 14 });
    b.add("line", { kind: "sewer", points: [[-700, 1640], [2600, 1640]], z: -180, width: 24 });
    b.add("line", { kind: "gas", points: [[1330, 1520], [1330, 880]], entity: "sensor.gas_flow", max: 3, z: -100 });
    b.add("line", { kind: "water", points: [[1370, 1580], [1370, 880]], entity: "sensor.water_flow", max: 20, z: -120 });
    b.add("line", { kind: "sewer", points: [[700, 880], [700, 1640]], z: -180, width: 12 });
  }

  // ---------------------------------------------------------------- ground floor
  {
    const b = builder(ground);
    const s = shell(b, 1200, 900);
    const livKit = b.wall(700, 0, 700, 500);
    const midA = b.wall(0, 500, 400, 500);
    const midB = b.wall(400, 500, 700, 500);
    b.wall(700, 500, 1200, 500);
    const office = b.wall(400, 500, 400, 900);
    const bath = b.wall(700, 500, 700, 900);
    b.rect("room", 0, 0, 700, 500, { name: "Living room", floor: "parquet", temp_entity: "sensor.living_temperature", climate_entity: "climate.living_room" });
    b.rect("room", 700, 0, 1200, 500, { name: "Kitchen", floor: "tiles", temp_entity: "sensor.kitchen_temperature" });
    b.rect("room", 0, 500, 400, 900, { name: "Office", floor: "laminate", temp_entity: "sensor.office_temperature", climate_entity: "climate.office_ac" });
    b.rect("room", 400, 500, 700, 900, { name: "Hallway", floor: "stone", motion_entity: "binary_sensor.hall_motion" });
    b.rect("room", 700, 500, 1200, 900, {
      name: "Bathroom",
      floor: "marble",
      temp_entity: "sensor.bath_temperature",
      humidity_entity: "sensor.bath_humidity",
      climate_entity: "climate.bathroom",
      floor_heating: true,
    });
    b.door(s.bottom, 650, { width: 100, entity: "binary_sensor.front_door", lock_entity: "lock.front_door" });
    b.door(s.top, 350, { width: 220, kind: "sliding", entity: "binary_sensor.terrace_door", cover_entity: "cover.terrace_awning", cover_type: "awning", awning_depth: 280 });
    b.door(midB, 150, { entity: "binary_sensor.living_door", hinge: "end" });
    b.door(office, 200, { swing: -1 });
    b.door(bath, 150, { swing: 1, hinge: "end" });
    b.door(livKit, 380, { width: 100, kind: "double" });
    b.window(s.top, 950, { width: 160, entity: "binary_sensor.kitchen_window", cover_entity: "cover.kitchen_blind", cover_type: "venetian" });
    b.window(s.left, 650, { width: 180, sashes: 2, entity: "binary_sensor.living_window", cover_entity: "cover.living_blind" });
    b.window(s.left, 200, { width: 120 });
    b.window(s.right, 250, { width: 120 });
    b.window(s.right, 700, { width: 80, sill: 140, height: 80, entity: "binary_sensor.bath_window" });
    void midA;
    b.device(350, 230, "light.living_room", { radius: 380 });
    b.device(600, 420, "light.living_floor_lamp", { radius: 200 });
    b.device(950, 250, "light.kitchen", { radius: 330 });
    b.device(1150, 470, "light.kitchen_led", { visual: "led", rotation: 0, radius: 180 });
    b.device(550, 700, "light.hallway", { radius: 230 });
    b.device(200, 700, "light.office", { radius: 260 });
    b.device(950, 700, "light.bathroom", { radius: 260 });
    b.device(350, 470, "climate.living_room", { visual: "radiator", rotation: -90 });
    b.device(30, 780, "climate.office_ac", { visual: "ac", rotation: 0 });
    b.device(660, 420, "sensor.living_temperature", { visual: "sensor" });
    b.device(650, 620, "binary_sensor.hall_motion", { visual: "motion" });
    b.device(660, 250, "media_player.living_tv", { visual: "tv", rotation: 180 });
    b.device(60, 450, "media_player.living_speaker", { visual: "speaker" });
    b.device(560, 980, "camera.front_door", { visual: "camera", rotation: 90, radius: 400, z: 240 });
    b.device(1120, 800, "fan.bathroom", { visual: "fan" });
    b.device(1120, 80, "binary_sensor.kitchen_smoke", { visual: "smoke" });
    b.device(780, 880, "binary_sensor.washer_leak", { visual: "leak" });
    b.add("shape", { kind: "furniture", name: "Sofa", points: [[120, 300], [420, 300], [420, 390], [120, 390]] });
    b.add("shape", { kind: "furniture", name: "Kitchen island", points: [[850, 200], [1080, 200], [1080, 300], [850, 300]], height: 90 });
    b.add("shape", { kind: "stairs", name: "Stairs", points: [[420, 720], [680, 720], [680, 880], [420, 880]] });
  }

  // ---------------------------------------------------------------- upper floor
  {
    const b = builder(upper);
    const s = shell(b, 1200, 900);
    b.wall(700, 0, 700, 500);
    const mid = b.wall(0, 500, 1200, 500);
    b.wall(400, 500, 400, 900);
    b.wall(700, 500, 700, 900);
    b.rect("room", 0, 0, 700, 500, { name: "Bedroom", floor: "carpet", temp_entity: "sensor.bedroom_temperature", climate_entity: "climate.bedroom_ac" });
    b.rect("room", 700, 0, 1200, 500, { name: "Kids room", floor: "laminate", floor_heating: true, climate_entity: "climate.study", temp_entity: "sensor.kids_temperature" });
    b.rect("room", 0, 500, 400, 900, { name: "Bath", humidity_entity: "sensor.upper_bath_humidity" });
    b.rect("room", 400, 500, 700, 900, { name: "Landing" });
    b.rect("room", 700, 500, 1200, 900, { name: "Study", temp_entity: "sensor.study_temperature" });
    b.door(mid, 500, { hinge: "end", entity: "binary_sensor.bedroom_door" });
    b.door(mid, 870, { swing: -1 });
    b.door(mid, 250, { swing: -1, hinge: "end" });
    b.window(s.top, 350, { width: 200, sashes: 2, entity: "binary_sensor.bedroom_window", cover_entity: "cover.bedroom_shutter" });
    b.window(s.top, 950, { width: 140, entity: "binary_sensor.kids_window", cover_entity: "cover.kids_shutter", cover_type: "venetian" });
    b.window(s.right, 700, { width: 120, cover_entity: "cover.study_curtain", cover_type: "curtain" });
    b.window(s.bottom, 250, { width: 140 });
    b.window(s.left, 200, { width: 90 });
    b.device(350, 250, "light.bedroom", { radius: 340 });
    b.device(950, 250, "light.kids_room", { radius: 300 });
    b.device(950, 700, "light.study", { radius: 300 });
    b.device(30, 250, "climate.bedroom_ac", { visual: "ac", rotation: 0 });
    b.device(1170, 700, "climate.study", { visual: "radiator", rotation: 180 });
    b.device(1170, 450, "sensor.kids_temperature", { visual: "sensor" });
    b.add("shape", { kind: "furniture", name: "Bed", points: [[400, 120], [620, 120], [620, 380], [400, 380]], height: 50 });
  }

  // ---------------------------------------------------------------- roof
  {
    const b = builder(roof);
    b.rect("roof", 0, 0, 1200, 900, { style: "gable", pitch: 38, overhang: 50 });
    // South-facing roof side (north is up in the plan).
    b.rect("pv", 80, 500, 1120, 900, { name: "PV south", entity: "sensor.pv_power", peak: 430 });
  }

  // ---------------------------------------------------------------- garage
  {
    const b = builder(garage);
    const g = {
      top: b.wall(1250, 300, 1850, 300, 24),
      right: b.wall(1850, 300, 1850, 900, 24),
      bottom: b.wall(1850, 900, 1250, 900, 24),
      left: b.wall(1250, 900, 1250, 300, 24),
    };
    b.rect("room", 1250, 300, 1850, 900, { name: "Garage", floor: "concrete" });
    b.door(g.bottom, 300, { width: 280, kind: "garage", entity: "cover.garage_door" });
    b.door(g.left, 400, { width: 90, swing: -1 });
    b.window(g.right, 300, { width: 100, sill: 120, height: 70 });
    b.device(1550, 600, "light.garage", { radius: 380 });
    b.device(1700, 820, "vacuum.mower", { visual: "vacuum", z: 15 });
    b.rect("roof", 1250, 300, 1850, 900, { style: "flat", overhang: 20, color: "#57534e" });
    b.rect("pv", 1280, 330, 1820, 870, { name: "PV garage", entity: "sensor.pv_garage_power", tilt: 15, landscape: true });
    // Energy corner.
    b.device(1295, 380, "sensor.battery_soc", { visual: "battery", power_entity: "sensor.battery_power" });
    b.device(1280, 520, "sensor.inverter_power", { visual: "solar_inverter", z: 130 });
    b.device(1290, 860, "sensor.grid_power", { visual: "grid" });
    b.device(1340, 870, "sensor.gas_flow", { visual: "meter_gas", z: 120 });
    b.device(1380, 870, "sensor.water_flow", { visual: "meter_water", z: 40 });
    b.device(1830, 600, "sensor.wallbox_power", { visual: "ev_charger", rotation: 180 });
    b.device(1780, 380, "climate.heat_pump", { visual: "heat_pump", rotation: 0 });
    b.add("line", { kind: "battery", points: [[1295, 400], [1295, 470], [1282, 510]], entity: "sensor.battery_power", max: 5000, z: 100, width: 5 });
    b.add("line", { kind: "solar", points: [[1282, 530], [1290, 840]], entity: "sensor.inverter_power", max: 10000, z: 160, width: 5 });
    b.add("line", { kind: "electricity", points: [[1290, 840], [1262, 700], [1200, 700]], entity: "sensor.home_power", max: 6000, z: 30, width: 5 });
  }

  return {
    revision: 0,
    settings: {
      ...DEFAULT_SETTINGS,
      energy: {
        solar_power: "sensor.inverter_power",
        grid_power: "sensor.grid_power",
        battery_power: "sensor.battery_power",
        battery_soc: "sensor.battery_soc",
        home_power: "sensor.home_power",
        gas_flow: "sensor.gas_flow",
        water_flow: "sensor.water_flow",
      },
    },
    levels: [garden, ground, upper, roof, garage],
  };
}
