<img alt="" src="custom_components/digital_twin/brand/icon@2x.png" height="96">

# Digital Twin for Home Assistant

[![HACS validation](https://github.com/mKenfenheuer/ha-digital-twin/actions/workflows/hacs.yml/badge.svg?branch=main)](https://github.com/mKenfenheuer/ha-digital-twin/actions/workflows/hacs.yml)
[![hassfest](https://github.com/mKenfenheuer/ha-digital-twin/actions/workflows/hassfest.yml/badge.svg?branch=main)](https://github.com/mKenfenheuer/ha-digital-twin/actions/workflows/hassfest.yml)
[![Tests](https://github.com/mKenfenheuer/ha-digital-twin/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/mKenfenheuer/ha-digital-twin/actions/workflows/test.yml)

A custom integration that adds a sidebar panel to Home Assistant. You draw your floors, roof, garage and garden there, place your devices, and then watch the house live in 2D and 3D.

![3D view of the demo house with PV, garage and street](screenshots/3d.png)

## Features

- Doors and windows open when their contact sensors open. Roller shutters (Rollläden), external venetian blinds (Raffstore/Jalousien, including slat tilt), awnings (Markisen), curtains and garage doors move with their cover position.
- Lamps glow in their real colour and brightness. In 3D they light the room.
- Rooms are coloured by temperature, humidity, heating, cooling or presence. Floors can be parquet, laminate, tiles, natural stone, marble, carpet or concrete.
- Radiators show heat; underfloor heating loops glow and flow while heating or cooling.
- Air conditioners blow, radiators send out heat, fans spin, cameras show their field of view, sprinklers spray.
- PV modules lie on the roof and light up with production. Battery, inverter, wallbox, heat pump, grid connection, gas and water meters show their values.
- Supply lines for electricity, PV, battery, gas, water, heating, waste water and data show the flow and its direction. They run underground, on the surface or as an overhead line on poles, and connect automatically to matching devices and poles.
- Sun and moon are placed from `sun.sun` and the home location, including the moon phase. The sun lights the day, moonlight the night, both with shadows; lamps cast light through windows and doors.
- Weather from a `weather.*` entity: clouds, rain, snow (snow lies only on roofs, lawn, trees and hedges), hail, fog, thunderstorms and wind.
- A dashboard card shows the house in 3D or as a plan from a preset view: overview, from above, or from one side.
- Phones, watches and tags located by the BLE-Loc integration move live through the plan and the 3D view, each with its accuracy circle.

The panel follows the Home Assistant UI. It uses the app toolbar, view tabs, Material Design Icons, `ha-form` with the entity, area and floor selectors, the theme and state colours, the more-info dialog and HA's notifications. Light and dark themes work without extra settings.

## Screenshots

| Live plan | Plan at night, dark theme |
| --- | --- |
| ![Live plan](screenshots/plan.png) | ![Plan at night in the dark theme](screenshots/plan-dark-night.png) |
| **Height cut through the house** | **Editor** |
| ![Height cut](screenshots/3d-height-cut.png) | ![Editor](screenshots/edit.png) |
| **Snow** | **Night with moonlight** |
| ![Snow](screenshots/3d-snow.png) | ![Night](screenshots/3d-night.png) |
| **Supply lines and overhead power line** | |
| ![Street with overhead line](screenshots/3d-street.png) | |

## Installation

### HACS

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=mKenfenheuer&repository=ha-digital-twin&category=integration)

1. Search for **Digital Twin** in HACS. Until the integration is listed in the HACS default repository, add `https://github.com/mKenfenheuer/ha-digital-twin` under *Custom repositories* with the type *Integration*.
2. Download it and restart Home Assistant.
3. Go to *Settings → Devices & services → Add integration → Digital Twin*.

[![Open your Home Assistant instance and start setting up Digital Twin.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=digital_twin)

### Manual

Copy `custom_components/digital_twin` into your `config/custom_components/` folder, restart Home Assistant and add the integration as above.

The integration needs Home Assistant 2024.12 or newer. The sidebar title, icon and whether only administrators may open the panel can be changed in the integration options.

## Getting started

Open **Digital Twin** in the sidebar and choose **Edit** (administrators only). You can:

- start with an empty floor,
- create one level per Home Assistant floor with *Use my Home Assistant floors*, or
- load the demo house to try everything out.

All levels share one coordinate system in centimetres. Draw the garage, the roof and the garden in the same place as the house, so that everything lines up in 3D. Use the level's *elevation* to stack it (for example ground floor 0 cm, upper floor 290 cm, roof 580 cm). A garden level slightly below 0 (for example −5 cm) avoids flickering with the house floor. Levels whose elevations differ by 50 cm or less form one storey: the garden, the ground floor and the garage. The plan, the editor and the 3D view show one entry per storey and draw its levels together. In the editor you can select elements of every level of the storey; new garden areas, trees and lines go to the garden level, other elements to the level whose rooms you draw in. A level in the tip of the roof (a loft) shares the storey with the roof.

### Tools

| Tool | Use |
| --- | --- |
| Select | Select, move, edit corners (drag the small dots on edges to add corners). |
| Wall | Click corner by corner; double-click, Enter or Esc to stop. Walls snap to the grid, to 90° and to existing corners. Shift turns snapping off. |
| Room | Drag a rectangle; walls are added automatically. |
| Polygon | Click the corners of an irregular room. |
| Door / Window | Click on a wall. Drag them along the wall later. |
| Device | Click to place, then pick the entity. |
| Garden | Lawn, beds, hedges, paths, terrace, driveway, pool, stairs, balcony, stairwell / floor opening, carport, furniture. |
| Tree, Roof, Text | Trees, roofs (gable, hip, pyramid, shed, flat) with gutters and downpipes, labels. |
| Column | Round or square columns, for example under a canopy or a carport. A column reaches up to the roof above it, otherwise to the ceiling. |
| PV | Draw the PV area on the roof. The first edge you draw sets the module rows (usually the eaves). |
| Line | Supply lines: electricity, PV, battery, gas, water, heating, waste water, data. Negative height means underground; in 3D these show with *Underground lines* switched on. |

### Stairs, balconies and stairwells

- **Stairs**: draw a rectangle on the lower floor. The first edge you draw is where the stairs start. Choose *Straight* or *Half turn with landing*; with a half turn the first flight runs on the side of the first point and the landing is at the far end. The stairs rise up to the next floor unless you set the total rise. Free sides get a handrail; sides along a wall do not.
- **Stairwell / floor opening**: draw it on the upper floor above the stairs. It cuts a hole into the floor slab and puts a railing around it. List sides that need no railing (for example where the stairs arrive) under *Sides without railing*.
- **Balcony**: draw the outline on the floor it belongs to. It becomes a slab at floor height with a glass railing on every side that does not run along a wall.

### Roofs, gutters and downpipes

- **Styles**: gable (4 corners), hip (any convex outline, every side gets its own slope), pyramid (all faces rise to one tip) and shed or flat roofs.
- **Bay roofs**: list the sides that run along the house under *Sides against a wall*. A hip roof then rises towards the wall; a pyramid roof becomes half a pyramid with its tip in the middle of the wall.
- **Overhang**: *Overhang* in cm applies to every side. *Overhang per side* sets each side on its own, for example `40, 80, 40, 80` for 40 cm at the eaves and 80 cm at the gable ends.
- **Gutters** run along the eaves of every pitched roof; set *Gutters* to *None* to leave them out. Where two roofs meet, the gutter stops at the valley.
- **Downpipes**: list the corners under *Downpipes at corners*, for example `1, 3`. Corners left out have none. The pipe runs from the gutter back to the wall and down to the ground.
- The selected roof shows its corners (C1, C2 …) and sides (S1, S2 …) on the plan, so you can find the numbers.
- **Entrance canopy**: draw the roof on the ground floor, choose *Pyramid* with the side against the house under *Sides against a wall*, and place a *Column* under each free corner.

### Exact lengths and units

- Click a length label of the selected wall, room, garden area, roof or line and type the new length. The start point stays, the end moves; connected walls follow, and rectangles stay rectangular.
- While drawing walls, rooms or lines, just type a number: the next segment gets exactly that length in the direction of the mouse.
- Lengths are shown and entered in metric (`3.45 m`, `345 cm`) or imperial units (`11' 4"`, `11 ft 4 in`). The panel follows Home Assistant's unit system; *Edit → Site settings → Units* overrides it. Any notation is accepted in both modes, for example `12 ft` in a metric setup.

Keyboard: `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+Y` redo, `Ctrl/Cmd+S` save, `Ctrl/Cmd+D` duplicate, `Del` delete, arrow keys nudge (Shift: 10×). Tool keys: `V` select, `W` wall, `R` room, `P` polygon, `D` door, `N` window, `E` device, `G` garden, `T` tree, `O` roof, `S` PV, `L` line.

### Rooms and areas

Link a room to a Home Assistant area. The temperature, humidity, climate and presence sensors of that area are then used automatically; you can override each one. *Rooms from areas* creates a room for every area of the level's HA floor. *Place area devices* puts all devices of the area into the room. On a device, *Move to area* sets the device's HA area to the room it stands in.

### Tracing an existing plan

Put a scan or an architect's drawing into `/config/www/` and set it as the level's tracing image (`/local/plan.png`). Set its real width in metres and draw on top of it.

### Energy

- **PV array**: power sensor of the array and the module peak power. The panel lays out the modules and shows production as a share of the array's peak power. On flat roofs use *Rack tilt*.
- **Devices**: *Shown as* battery storage, PV inverter, grid connection, electricity/gas/water meter, EV charger, heat pump or hot-water tank. Batteries take the charge level as entity plus an optional power sensor.
- **Lines**: pick a flow sensor (power, flow rate or on/off). Positive values flow in drawing direction; *Reverse direction* flips it.
- **Energy summary**: in *Edit → Site settings → Energy summary*, choose the sensors for solar, grid, battery, home, gas and water. The values appear as a card in the plan and 3D views.

### Covers, heating and floors

- **Windows and doors**: add a cover entity and choose the type (roller shutter, external venetian blind, awning, curtain). Venetian blinds use `current_tilt_position`; awnings extend when open.
- **Rooms**: choose the floor material, and switch on *Underfloor heating* to draw the heating loop. It glows while the room's climate entity heats or cools.
- **Radiators and heat pumps** are devices; heating pipes are lines of the type *Heating / hot water*.

### Sky and weather

The sun and moon use the home location from *Settings → System → General*. North on the plan is set in *Edit → Site settings → North direction*. The weather entity is chosen there as well; without a choice, the first `weather.*` entity is used. Weather effects can be switched off.

### Live views

- **Plan**: one level at a time, with the garden or another level shown below. The palette button switches the room colouring.
- **3D**: rotate with one finger or the left mouse button, pan with two fingers or the right button, zoom with the wheel or a pinch. Show only the levels up to a chosen floor, pull the levels apart, or hide the roof. The *height cut* slices the house horizontally from the top down: through the roof (rooms under the roof stay visible), then storey by storey. Doors, windows and shutters are cut, not shortened, so their state stays correct.
- Tapping a lamp or switch toggles it; other devices open Home Assistant's details dialog. A long press always opens the details dialog. You can change this per device.
- Labels that would overlap are hidden. Room names have priority over values.

### BLE-Loc

BLE-Loc (domain `bleloc`) locates phones, watches and Bluetooth tags in the house. When both integrations are installed, the devices it locates appear in Digital Twin automatically; there is nothing to set up. BLE-Loc takes its floor plans from Digital Twin, so its positions use the levels and coordinates of your layout.

- **Plan**: a purple marker with the device's icon and name, and a translucent circle for the accuracy. Devices not seen for a while are drawn grey and dashed.
- **3D**: a pin 1.2 m above the floor of its level and the accuracy as a disc on the floor. Devices move smoothly between updates.
- A device appears on the storey of its level. Tapping it opens the details dialog of its tracker entity.
- The markers are not part of the layout and do not show in the editor. *BLE-Loc devices* switches them off: the marker button in the plan's toolbar or the switch in the 3D options. Both appear only when BLE-Loc is installed.

### Dashboard card

The integration adds the card *Digital Twin* to every dashboard. It shows the house in 3D or as a plan, from a preset view:

```yaml
type: custom:digital-twin-card
view: 3d            # 3d or plan
preset: top         # overview, top (bird's eye), north, east, south, west
level: Erdgeschoss  # optional: 3D shows this storey and everything below it; the plan shows this level
```

| Option | Meaning |
| --- | --- |
| `title` | Title above the view. |
| `elevation` | Camera angle in degrees, 90 looks straight down. Overrides the preset. |
| `azimuth` | Compass direction the camera looks from (0 north, 90 east …). Overrides the preset. |
| `zoom` | Above 1 comes closer, below 1 moves away. |
| `roof`, `trees` | `on` or `off`. Automatic hides both when you look down at one level. |
| `cut`, `explode`, `labels`, `underground` | As in the 3D view of the panel. |
| `bleloc` | `false` hides the devices located by BLE-Loc. Shown by default when BLE-Loc is installed. |
| `interactive` | `true` lets you turn and zoom the view. Off by default, so the page scrolls normally. |
| `auto_rotate` | `true` turns the house slowly. |
| `height` | For example `400px`. Without it the card is 16:10, or as large as its place in a sections dashboard. |
| `camera` | `position` and `target` in metres, for an exact view. |
| `hide_open_button` | Hides the button that opens the panel. |

To get an exact view, turn the 3D view in the panel as you like and press *Copy this view as a dashboard card*. Paste the result into a *Manual* card. Taps on devices work as in the panel.

## Data

The layout is stored in `.storage/digital_twin` and is part of every Home Assistant backup. *Edit → More → Export / Import layout* saves and loads it as JSON. If two people edit at once, the second save asks before overwriting.

## Development

```bash
# Preview without Home Assistant: a simulated instance with the demo house
python3 -m http.server 8765
open "http://127.0.0.1:8765/dev/index.html?demo=1&sim=1"   # also: view=3d|edit, dark=1, night=1
# The preview simulates BLE-Loc with devices walking through the demo house;
# bleloc=0 simulates Home Assistant without BLE-Loc, blestill=1 stops the devices.

# Backend tests
pip install pytest-homeassistant-custom-component
pytest

# Frontend unit tests (Node 22 or newer)
node --test tests/frontend/*.test.mjs

# Rebuild the bundled three.js after using new THREE.* classes in render3d.js
scripts/build-vendor.sh
```

Releases: set the same version in `manifest.json` and `const.py`, then publish a GitHub release with the tag `v<version>`. The release workflow attaches `digital_twin.zip`, which HACS installs.

The icon and logo in `custom_components/digital_twin/brand/` are rendered from `scripts/brand/icon.svg` with `scripts/brand/render.mjs` (puppeteer-core and a local Chrome).

The frontend is plain JavaScript modules without a build step:

| File | Content |
| --- | --- |
| `digital-twin-panel.js` | Panel element, views, editor, menus, dialogs |
| `render2d.js` | SVG plan: walls, openings, rooms, garden, PV, lines, effects |
| `render3d.js` | three.js scene: geometry, animations, lights, sun, labels |
| `glyphs.js` | Device states, icons and effects |
| `inspector.js` | `ha-form` schemas for the property panel |
| `model.js` | Data model, geometry, entity helpers |
| `bleloc.js` | Devices located by BLE-Loc: subscription, storeys, plan markers |

## Licence

Digital Twin is licensed under the [GNU General Public License v3.0](LICENSE).

Bundled third-party code:

- [three.js](https://threejs.org) (MIT), bundled in `frontend/vendor/three.js`.
- [Material Design Icons](https://pictogrammers.com/library/mdi/) (Pictogrammers Free License), in `frontend/icons.js`.
