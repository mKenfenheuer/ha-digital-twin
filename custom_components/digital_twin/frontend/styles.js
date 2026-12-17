export const STYLES = `
:host {
  display: block;
  /* Home Assistant puts custom panels into a container without a fixed height,
     so the panel takes the viewport height itself (like other HA pages). */
  height: 100vh;
  height: 100dvh;
  --dt-accent: var(--primary-color, #03a9f4);
  --dt-on-accent: var(--text-primary-color, #fff);
  --dt-bg: var(--primary-background-color, #fafafa);
  --dt-card: var(--ha-card-background, var(--card-background-color, #fff));
  --dt-text: var(--primary-text-color, #212121);
  --dt-text2: var(--secondary-text-color, #727272);
  --dt-divider: var(--divider-color, rgba(0, 0, 0, 0.12));
  --dt-radius: var(--ha-card-border-radius, 12px);
  --dt-heat: var(--state-climate-heat-color, #ff8100);
  --dt-cool: var(--state-climate-cool-color, #2b9af9);
  /* Devices located by BLE-Loc, in BLE-Loc's device colour. */
  --dt-bleloc: var(--bleloc-device-color, #ab47bc);
  --dt-floor: #ece7df;
  --dt-wall: #3f3f46;
  --dt-plan-bg: var(--secondary-background-color, #f4f3f0);
  --dt-elev: 0 5px 5px -3px rgba(0,0,0,.2), 0 8px 10px 1px rgba(0,0,0,.14), 0 3px 14px 2px rgba(0,0,0,.12);
  font-family: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, Roboto, "Noto Sans", sans-serif));
  -webkit-font-smoothing: antialiased;
  color: var(--dt-text);
}
:host([dark]) { --dt-floor: #3b3936; --dt-wall: #d4d4d8; --dt-plan-bg: #18181a; }
* { box-sizing: border-box; }
.root { display: flex; flex-direction: column; height: 100%; background: var(--dt-bg); position: relative; overflow: hidden; }
svg.mdi { width: 24px; height: 24px; fill: currentColor; flex: none; }

/* ------------------------------------------------ app toolbar (like other HA panels) */
header { flex: none; }
.toolbar {
  display: flex; align-items: center; height: var(--header-height, 56px); padding: 0 12px 0 4px;
  background: var(--app-header-background-color, var(--dt-accent));
  color: var(--app-header-text-color, var(--dt-on-accent));
  border-bottom: var(--app-header-border-bottom, none);
  gap: 4px;
}
.main-title {
  margin: 0 12px 0 8px; font-size: var(--ha-font-size-xl, 20px); font-weight: var(--ha-font-weight-normal, 400);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto;
}
.tabs { display: flex; height: 100%; flex: 1; min-width: 0; }
.tab {
  display: inline-flex; align-items: center; gap: 8px; height: 100%; padding: 0 16px; min-width: 64px;
  border: 0; background: none; color: inherit; font: inherit; font-size: 14px; font-weight: 500; letter-spacing: .1px;
  cursor: pointer; opacity: .72; border-bottom: 2px solid transparent; border-top: 2px solid transparent;
}
.tab svg.mdi { width: 20px; height: 20px; }
.tab:hover { opacity: 1; }
.tab.active { opacity: 1; border-bottom-color: currentColor; }
.actions { display: flex; align-items: center; gap: 2px; }
.icon-btn {
  width: 48px; height: 48px; border-radius: 50%; border: 0; background: none; color: inherit;
  display: inline-flex; align-items: center; justify-content: center; cursor: pointer; position: relative; flex: none;
}
.icon-btn::before { content: ""; position: absolute; inset: 4px; border-radius: 50%; background: currentColor; opacity: 0; transition: opacity .15s; }
.icon-btn:hover::before { opacity: .08; }
.icon-btn:active::before { opacity: .14; }
.icon-btn:disabled { opacity: .38; cursor: default; }
.icon-btn:disabled::before { display: none; }

.levelbar {
  display: flex; gap: 8px; padding: 8px 12px; overflow-x: auto; background: var(--dt-bg);
  border-bottom: 1px solid var(--dt-divider); scrollbar-width: none;
}
.levelbar::-webkit-scrollbar { display: none; }
.chip {
  display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 16px 0 8px; border-radius: 8px;
  border: 1px solid var(--outline-color, var(--dt-divider)); background: var(--dt-card); color: var(--dt-text);
  font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; white-space: nowrap; flex: none;
}
.chip svg.mdi { width: 18px; height: 18px; color: var(--dt-text2); }
.chip:hover { background: color-mix(in srgb, var(--dt-text) 6%, var(--dt-card)); }
.chip.selected { background: color-mix(in srgb, var(--dt-accent) 18%, var(--dt-card)); border-color: transparent; color: var(--dt-text); }
.chip.selected svg.mdi { color: var(--dt-accent); }

/* ------------------------------------------------ buttons (Material 3, like ha-button) */
.ha-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 16px;
  border-radius: var(--ha-button-border-radius, 20px); border: 0; font: inherit; font-size: 14px; font-weight: 500;
  letter-spacing: .1px; cursor: pointer; background: none; color: var(--dt-accent); white-space: nowrap;
}
.ha-btn svg.mdi { width: 18px; height: 18px; }
.ha-btn.text:hover, .ha-btn.outlined:hover { background: color-mix(in srgb, var(--dt-accent) 8%, transparent); }
.ha-btn.outlined { border: 1px solid var(--outline-color, var(--dt-divider)); }
.ha-btn.filled { background: var(--dt-accent); color: var(--dt-on-accent); }
.ha-btn.filled:hover { box-shadow: 0 1px 3px rgba(0,0,0,.3); }
.ha-btn.danger { color: var(--error-color, #db4437); }
.ha-btn.filled.danger { background: var(--error-color, #db4437); color: #fff; }
.ha-btn.small { height: 32px; padding: 0 12px; }
.ha-btn:disabled { opacity: .5; cursor: default; box-shadow: none; }
.ha-btn.onbar { color: inherit; margin-left: 4px; }
.ha-btn.onbar.filled { background: var(--app-header-text-color, #fff); color: var(--app-header-background-color, var(--dt-accent)); }

/* ------------------------------------------------ layout */
.body { flex: 1; display: flex; min-height: 0; position: relative; }
.stage { flex: 1; position: relative; overflow: hidden; background: var(--dt-plan-bg); touch-action: none; }
.stage svg.plan { width: 100%; height: 100%; display: block; user-select: none; -webkit-user-select: none; }
.stage.panning svg.plan { cursor: grabbing; }
.stage.tool-draw svg.plan { cursor: crosshair; }
.stage .host3d { position: absolute; inset: 0; }
.dt3-canvas { width: 100%; height: 100%; display: block; touch-action: none; }
.dt3-labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.dt3-label {
  position: absolute; left: 0; top: 0; white-space: nowrap; font-size: 12px; font-weight: 500; padding: 3px 10px; border-radius: 12px;
  background: var(--dt-card); color: var(--dt-text); border: 1px solid var(--dt-divider); box-shadow: 0 1px 3px rgba(0,0,0,.25); text-align: center; line-height: 1.35;
}
.dt3-label.room span { display: block; font-size: 11px; font-weight: 400; color: var(--dt-text2); }
.dt3-label.free { background: transparent; box-shadow: none; }
.dt3-label.ble { border-color: var(--dt-bleloc); }
.dt3-label.ble.stale { border-style: dashed; border-color: var(--dt-text2); color: var(--dt-text2); }

/* tools: navigation-rail style */
.tools {
  width: 72px; flex: none; background: var(--dt-card); border-right: 1px solid var(--dt-divider);
  display: flex; flex-direction: column; align-items: center; padding: 8px 0; gap: 4px; overflow-y: auto; scrollbar-width: none;
}
.tool {
  width: 64px; border: 0; background: none; color: var(--dt-text2); cursor: pointer; font: inherit; font-size: 12px; font-weight: 500;
  display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 2px 0;
}
.tool svg.mdi { width: 56px; height: 32px; padding: 4px 16px; border-radius: 16px; transition: background .15s; }
.tool:hover svg.mdi { background: color-mix(in srgb, var(--dt-text) 8%, transparent); }
.tool.active { color: var(--dt-text); }
.tool.active svg.mdi { background: color-mix(in srgb, var(--dt-accent) 22%, transparent); color: var(--dt-accent); }
.tools .divider { width: 40px; border-top: 1px solid var(--dt-divider); margin: 4px 0; }

/* side panel with cards, like HA config pages */
.side { width: 360px; flex: none; background: var(--dt-bg); border-left: 1px solid var(--dt-divider); overflow-y: auto; padding: 8px 8px 24px; }
.card {
  background: var(--dt-card); border-radius: var(--dt-radius);
  border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--dt-divider));
  box-shadow: var(--ha-card-box-shadow, none); color: var(--dt-text);
}
.side .card { margin-bottom: 8px; }
.card-header { display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 4px 4px 0 16px; font-size: 16px; font-weight: 500; }
.card-content { padding: 4px 16px 12px; }
.card-actions { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 8px; border-top: 1px solid var(--dt-divider); }
.note, .muted { margin: 8px 0 0; font-size: 13px; line-height: 1.45; color: var(--dt-text2); }
.list { padding-bottom: 6px; }
.list-item { display: flex; align-items: center; gap: 16px; min-height: 56px; padding: 0 4px 0 16px; cursor: pointer; }
.list-item:hover { background: color-mix(in srgb, var(--dt-text) 4%, transparent); }
.list-item.selected { background: color-mix(in srgb, var(--dt-accent) 12%, transparent); }
.list-item svg.lead { color: var(--state-icon-color, var(--dt-text2)); }
.list-item.selected svg.lead { color: var(--dt-accent); }
.list-item .icon-btn { width: 40px; height: 40px; color: var(--dt-text2); }
.li-text { flex: 1; min-width: 0; }
.li-text .primary { font-size: 15px; }
.li-text .secondary { font-size: 13px; color: var(--dt-text2); }
ha-form { display: block; }

/* fallback form fields (used only when ha-form is unavailable) */
.fld { display: flex; flex-direction: column; gap: 4px; margin-bottom: 14px; }
.flabel { font-size: 12px; color: var(--dt-text2); }
.fld input[type=text], .fld input[type=number], .fld select, .toolopts select, .toolopts input[type=number] {
  width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--outline-color, var(--dt-divider)); border-radius: 8px;
  background: var(--dt-card); color: var(--dt-text); font: inherit; font-size: 14px; min-width: 0;
}
.fld input:focus, .fld select:focus { outline: 2px solid var(--dt-accent); outline-offset: -1px; border-color: transparent; }
.tf { display: flex; align-items: center; gap: 8px; }
.tf .unit { color: var(--dt-text2); font-size: 13px; }
.helper { font-size: 12px; color: var(--dt-text2); }
.row { display: flex; gap: 8px; align-items: center; }
.fld input[type=color] { width: 48px; height: 32px; padding: 0; border: 1px solid var(--dt-divider); border-radius: 8px; background: none; }
.switchrow { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 40px; font-size: 14px; margin-bottom: 6px; }
input.switch, .switchrow input[type=checkbox] { width: 36px; height: 20px; accent-color: var(--dt-accent); }

/* floating cards on the stage */
.toolopts { position: absolute; left: 12px; top: 12px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 8px 12px;
  background: var(--dt-card); border-radius: var(--dt-radius); box-shadow: var(--dt-elev); font-size: 14px; max-width: calc(100% - 24px); }
.toolopts select { width: auto; }
.toolopts input[type=number] { width: 80px; }
.toolopts label { display: inline-flex; align-items: center; gap: 6px; }
.hintbar { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); background: var(--dt-card); color: var(--dt-text2);
  padding: 8px 16px; border-radius: 20px; font-size: 13px; pointer-events: none; white-space: nowrap; max-width: calc(100% - 140px);
  overflow: hidden; text-overflow: ellipsis; box-shadow: 0 1px 4px rgba(0,0,0,.18); }
.fab { position: absolute; right: 16px; bottom: 16px; display: flex; flex-direction: column; gap: 8px; }
.fab .icon-btn { background: var(--dt-card); color: var(--dt-text); box-shadow: 0 1px 4px rgba(0,0,0,.25); width: 44px; height: 44px; }
.fab .icon-btn::before { inset: 0; }
.panel3d { position: absolute; left: 16px; bottom: 16px; width: 230px; padding: 12px 16px 8px; box-shadow: var(--dt-elev); border: 0; }
.panel3d .fld { margin-bottom: 8px; }
.slider { display: flex; flex-direction: column; font-size: 12px; color: var(--dt-text2); margin-bottom: 4px; }
.slider input { width: 100%; accent-color: var(--dt-accent); }
.legend { position: absolute; right: 16px; top: 16px; background: var(--dt-card); border-radius: var(--dt-radius); box-shadow: 0 1px 4px rgba(0,0,0,.2); padding: 8px 12px; font-size: 12px; font-weight: 500; }
.legend .bar { width: 160px; height: 8px; border-radius: 4px; margin: 6px 0 3px; }
.legend .ends { display: flex; justify-content: space-between; color: var(--dt-text2); font-weight: 400; }
.energybox { position: absolute; left: 16px; top: 16px; pointer-events: none; }
.card.energy { padding: 6px 4px; min-width: 190px; box-shadow: 0 1px 4px rgba(0,0,0,.2); border: 0; }
.erow { display: flex; align-items: center; gap: 10px; height: 32px; padding: 0 12px; font-size: 14px; }
.erow svg.mdi { width: 20px; height: 20px; color: var(--ec); }
.erow .elabel { flex: 1; color: var(--dt-text2); }
.erow .evalue { font-weight: 500; font-variant-numeric: tabular-nums; }
/* sky card (weather, sun and moon) and legend, top right */
.skybox { position: absolute; right: 16px; top: 16px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; }
.skybox .legend { position: static; }
.card.sky { padding: 8px 12px 8px; border: 0; box-shadow: 0 1px 4px rgba(0,0,0,.2); display: flex; align-items: center; gap: 10px; }
.sky .wx { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 96px; white-space: nowrap; }
.sky .wx-main { display: flex; align-items: center; gap: 6px; font-size: 18px; font-weight: 500; }
.sky .wx-main svg.mdi { width: 26px; height: 26px; color: var(--state-weather-icon-color, var(--dt-accent)); }
.sky .wx-sub { font-size: 12px; color: var(--dt-text2); }
.sky .compass { width: 76px; height: 76px; flex: none; }
.compass .ring { fill: none; stroke: var(--dt-divider); stroke-width: 1.5; }
.compass .ring.mid { stroke-dasharray: 2 3; }
.compass .north { fill: var(--dt-text2); font-size: 11px; font-weight: 600; text-anchor: middle; dominant-baseline: central; }
.compass .sun { fill: var(--energy-solar-color, #ff9800); }
.compass .moon-dark { fill: color-mix(in srgb, var(--dt-text2) 35%, transparent); }
.compass .moon-lit { fill: #f4f1e4; stroke: #9ca3af; stroke-width: .6; }
.compass .below { opacity: .35; }

/* weather overlay on the plan */
.weatherfx { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.weatherfx > div { position: absolute; inset: -60%; }
.wx-rain { background-image: var(--rain-tile); animation: wx-fall .45s linear infinite; }
.wx-rain.slow { animation-duration: .7s; opacity: .6; background-size: 90px 90px; }
.wx-snow { background-image: var(--snow-tile); animation: wx-fall-slow 7s linear infinite; }
.wx-snow.slow { animation-duration: 11s; opacity: .7; background-size: 110px 110px; }
.wx-hail { background-image: var(--hail-tile); animation: wx-fall .6s linear infinite; }
.wx-fog { inset: 0 !important; background: linear-gradient(180deg, rgba(225,230,235,.55), rgba(225,230,235,.85)); }
.wx-flash { inset: 0 !important; background: rgba(255,255,255,.9); opacity: 0; animation: wx-flash 7.3s infinite; }
@keyframes wx-fall { to { background-position: 0 120px; } }
@keyframes wx-fall-slow { to { background-position: 40px 240px; } }
@keyframes wx-flash { 0%, 90%, 93%, 96%, 100% { opacity: 0; } 91%, 94.5% { opacity: .75; } }

.banner { background: color-mix(in srgb, var(--warning-color, #ffa600) 20%, var(--dt-card)); color: var(--dt-text); padding: 8px 16px; font-size: 14px; display: flex; gap: 12px; align-items: center; border-bottom: 1px solid var(--dt-divider); }
.empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 16px; }
.empty-card { max-width: 480px; padding: 32px 24px 24px; text-align: center; }
.empty-card svg.hero { width: 64px; height: 64px; color: var(--dt-accent); }
.empty-card h1 { margin: 12px 0 8px; font-size: var(--ha-font-size-2xl, 24px); font-weight: 400; }
.empty-card p { margin: 0; color: var(--dt-text2); line-height: 1.5; }
.empty-actions { display: flex; flex-direction: column; align-items: center; gap: 8px; margin-top: 24px; }
.spinner { width: 40px; height: 40px; margin: 8px auto; border: 4px solid color-mix(in srgb, var(--dt-accent) 25%, transparent); border-top-color: var(--dt-accent); border-radius: 50%; animation: dt-spin 1s linear infinite; }

/* menu and dialog */
.menu { position: absolute; z-index: 20; min-width: 200px; max-width: 320px; padding: 8px 0; background: var(--dt-card); border-radius: 4px; box-shadow: var(--dt-elev); }
.menu-item { display: flex; align-items: center; gap: 16px; width: 100%; height: 48px; padding: 0 16px; border: 0; background: none; color: var(--dt-text); font: inherit; font-size: 16px; text-align: left; cursor: pointer; }
.menu-item:hover { background: color-mix(in srgb, var(--dt-text) 6%, transparent); }
.menu-item svg.mdi, .menu-item span.mdi { width: 24px; height: 24px; color: var(--dt-text2); }
.menu-item .grow { flex: 1; }
.menu-item svg.check { color: var(--dt-accent); }
.menu-item.danger, .menu-item.danger svg.mdi { color: var(--error-color, #db4437); }
.dialog-scrim { position: absolute; inset: 0; z-index: 30; background: rgba(0,0,0,.32); display: flex; align-items: center; justify-content: center; padding: 24px; }
.dialog { background: var(--mdc-theme-surface, var(--dt-card)); color: var(--dt-text); border-radius: var(--ha-dialog-border-radius, 28px); padding: 24px 24px 16px; max-width: 420px; width: 100%; box-shadow: var(--dt-elev); }
.dialog h2 { margin: 0 0 16px; font-size: 24px; font-weight: 400; }
.dialog p { margin: 0; color: var(--dt-text2); line-height: 1.5; font-size: 14px; }
.dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 24px; }
.sidetoggle { display: none; }

@media (max-width: 870px) {
  .main-title { display: none; }
  .tab { padding: 0 12px; min-width: 48px; }
  .tab span { display: none; }
  .tab { min-width: 44px; padding: 0 10px; }
  .toolbar { padding-right: 4px; }
  .actions .icon-btn { width: 40px; height: 40px; }
  .ha-btn.onbar { padding: 0 10px; }
  .ha-btn.onbar .lbl { display: none; }
  .side { position: absolute; right: 0; left: 0; bottom: 0; width: auto; max-height: 60%; z-index: 4; border-left: 0; padding-top: 0;
    border-radius: 16px 16px 0 0; box-shadow: var(--dt-elev); transform: translateY(calc(100% - 48px)); transition: transform .25s; }
  .side.open { transform: none; }
  .sidetoggle { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 48px; border: 0; background: none; font: inherit; font-weight: 500; color: var(--dt-text); cursor: pointer; position: sticky; top: 0; background: var(--dt-bg); z-index: 1; }
  .tools { width: 60px; }
  .tool { width: 56px; font-size: 11px; }
  .tool svg.mdi { width: 48px; padding: 4px 12px; }
  .panel3d { width: 200px; }
  .hintbar { display: none; }
  .stage .fab { bottom: 64px; }
}

/* ---------------------------------------------------------------- SVG plan */
.dt-gridrect { pointer-events: none; }
.dt-grid-minor { stroke: rgba(127,127,127,.14); }
.dt-grid-major { stroke: rgba(127,127,127,.3); }
.dt-bg { pointer-events: none; }
.dt-ghost { opacity: .4; pointer-events: none; }
.dt-room polygon:first-child { stroke: rgba(0,0,0,.08); stroke-width: 1; transition: fill .6s; }
.dt-room.sel polygon:first-child, .dt-shape.sel polygon, .dt-roof.sel polygon { stroke: var(--dt-accent); stroke-width: 4; stroke-dasharray: 12 6; }
.dt-heattint { fill: color-mix(in srgb, var(--dt-heat) 22%, transparent); pointer-events: none; animation: dt-breathe 3s ease-in-out infinite; }
.dt-cooltint { fill: color-mix(in srgb, var(--dt-cool) 22%, transparent); pointer-events: none; animation: dt-breathe 3s ease-in-out infinite; }
.dt-motiontint { fill: rgba(139,92,246,.14); pointer-events: none; }
.dt-floorheat { pointer-events: none; animation: dt-breathe 2.5s ease-in-out infinite; }
.dt-night { fill: rgba(8,12,35,.5); pointer-events: none; }
.dt-shadows { pointer-events: none; }
.dt-shadows > * { fill: #0b1020; }
.dt-glows { mix-blend-mode: screen; pointer-events: none; }
:host(:not([dark])) .stage:not(.night) .dt-glows { mix-blend-mode: multiply; }
.dt-glow { pointer-events: none; }
.dt-shape polygon { stroke: rgba(0,0,0,.12); stroke-width: 1; }
.dt-shape > polyline { fill: none; stroke-width: 100; stroke-linejoin: round; stroke-linecap: round; }
.dt-shape > polyline.dt-walkline { stroke-width: 1.5px; stroke-linecap: butt; }
.dt-shape.k-carport polygon, .dt-shape.k-furniture polygon { stroke: rgba(0,0,0,.35); stroke-width: 2; stroke-dasharray: 8 6; }
.dt-stair-area { fill: var(--dt-floor); stroke: var(--dt-wall); stroke-width: 2px; vector-effect: non-scaling-stroke; }
.dt-tread { fill: color-mix(in srgb, var(--dt-floor) 80%, #8a6a4a); stroke: var(--dt-wall); stroke-width: 1px; vector-effect: non-scaling-stroke; }
.dt-tread.landing { fill: var(--dt-floor); }
.dt-walkline { fill: none; stroke: var(--dt-text); stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
.dt-walkstart { fill: none; stroke: var(--dt-text); stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
.dt-opening { fill: color-mix(in srgb, var(--dt-plan-bg) 70%, transparent); stroke: var(--dt-wall); stroke-width: 1.5px; vector-effect: non-scaling-stroke; stroke-dasharray: 8 5; }
.dt-opening-x { stroke: var(--dt-text2); stroke-width: 1px; vector-effect: non-scaling-stroke; stroke-dasharray: 8 5; }
.dt-railing { stroke: var(--dt-wall); stroke-width: 6; stroke-linecap: round; }
.dt-tree .crown { fill: #4f8f45; opacity: .85; stroke: #3b6e33; stroke-width: 3; }
.dt-tree .crown2 { fill: #63a957; opacity: .7; }
.dt-tree .trunk { fill: #7c5a3a; }
.dt-column circle, .dt-column rect { fill: #e7e2d8; stroke: var(--dt-wall); stroke-width: 3; }
.dt-column.sel circle, .dt-column.sel rect { stroke: var(--dt-accent); stroke-width: 4; }
.dt-tree.sel .crown { stroke: var(--dt-accent); stroke-width: 6; }
.dt-roofs.faint { opacity: .35; }
.dt-roof polygon { opacity: .85; stroke: #7a3424; stroke-width: 3; }
.dt-roof path { stroke: #7a3424; stroke-width: 4; fill: none; }
.dt-roof .dt-downpipe { fill: #9ea3a8; stroke: #52525b; stroke-width: 2; }
.dt-wall polygon { fill: var(--dt-wall); }
.dt-wall .dt-hit { stroke: transparent; }
.dt-wall.sel polygon { fill: var(--dt-accent); }
.dt-gap { fill: var(--dt-floor); opacity: .9; }
.dt-swing { fill: none; stroke: var(--dt-text2); stroke-width: 1.5; stroke-dasharray: 6 5; opacity: .7; }
.dt-leaf { transform: rotate(calc(var(--a, 0) * 1deg)); transform-origin: 0 0; }
.dt-leaf rect { fill: #a47148; }
.dt-door.open .dt-leaf rect { fill: #f97316; }
.dt-door.open .dt-gap { fill: rgba(249,115,22,.35); }
.dt-door.sel .dt-leaf rect, .dt-door.sel .dt-gap { fill: var(--dt-accent); }
.dt-slide { transform: translateX(calc(var(--s, 0) * 1px)); }
.dt-slide rect { fill: #93c5fd; stroke: #2563eb; stroke-width: 1; }
.dt-door.open .dt-slide rect { fill: #fdba74; stroke: #ea580c; }
.dt-slide-track { fill: #94a3b8; }
.dt-garage rect { fill: #a8a29e; stroke: #57534e; stroke-width: 1; }
.dt-door.open .dt-garage rect { fill: #fdba74; }
.dt-wframe { fill: var(--dt-plan-bg); stroke: var(--dt-wall); stroke-width: 1.5; }
.dt-glass { fill: #7dd3fc; }
.dt-glass.dark { fill: #475569; }
.dt-window.open .dt-glass { fill: #fdba74; }
.dt-window .sash rect { fill: #38bdf8; stroke: #0369a1; stroke-width: .8; }
.dt-window.open .sash rect { fill: #fb923c; stroke: #c2410c; }
.dt-window.sel .dt-wframe { fill: var(--dt-accent); }
.dt-shutter { fill: #4b5563; }
.dt-shutter.venetian { fill: #9ca3af; stroke: #4b5563; stroke-width: 1; stroke-dasharray: 2 2; }
.dt-awning { fill: url(#dt-awning); stroke: #2f7f86; stroke-width: 2; opacity: .85; }
.dt-curtain { stroke: #c8b49a; stroke-width: 6; stroke-linecap: round; fill: none; }
.unavail { opacity: .55; }
.dt-lockbadge circle { fill: #fff; stroke-width: 2; }
.dt-lockbadge path, .dt-lockbadge rect { fill: none; stroke-width: 2; }
.dt-lockbadge.locked circle, .dt-lockbadge.locked path, .dt-lockbadge.locked rect { stroke: #16a34a; }
.dt-lockbadge.unlocked circle, .dt-lockbadge.unlocked path, .dt-lockbadge.unlocked rect { stroke: #dc2626; }
.dt-label { text-anchor: middle; fill: var(--dt-text); paint-order: stroke; stroke: var(--dt-card); stroke-width: .32em; stroke-linejoin: round; pointer-events: none; font-weight: 500; }
.dt-roomlabel { pointer-events: none; }
.dt-roomlabel rect { fill: var(--dt-card); fill-opacity: .9; stroke: var(--dt-divider); stroke-width: 1px; vector-effect: non-scaling-stroke; }
.dt-roomlabel .dt-label { stroke: none; }
.dt-label.free { pointer-events: auto; font-weight: 600; }
.dt-label.free.sel { fill: var(--dt-accent); }
.dt-label.small { fill: var(--dt-text); }
.dt-label.room { text-anchor: start; }
.dt-room-name { font-weight: 500; }
.dt-room-val { font-size: .88em; font-weight: 400; fill: var(--dt-text2); }
.dt-measure.edit { pointer-events: auto; cursor: text; text-decoration: underline dotted; }
.lenedit { position: absolute; z-index: 6; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; gap: 4px; }
.lenedit input { width: 130px; height: 36px; padding: 0 10px; border: 2px solid var(--dt-accent); border-radius: 8px; background: var(--dt-card); color: var(--dt-text); font: inherit; font-size: 15px; text-align: center; box-shadow: var(--dt-elev); outline: none; }
.lenedit span { font-size: 11px; color: var(--dt-text2); background: var(--dt-card); padding: 1px 6px; border-radius: 6px; }
.dt-measure { text-anchor: middle; fill: var(--dt-accent); font-weight: 600; paint-order: stroke; stroke: var(--dt-card); stroke-width: .35em; stroke-linejoin: round; pointer-events: none; }
.dt-index { text-anchor: middle; fill: var(--dt-text); font-weight: 700; paint-order: stroke; stroke: var(--dt-card); stroke-width: .35em; stroke-linejoin: round; pointer-events: none; }

.dt-dev { cursor: pointer; }
/* Markers look like HA tile icons: tinted circle + coloured icon. */
.dt-dev-bg { fill: color-mix(in srgb, var(--state-inactive-color, var(--dt-text2)) 14%, var(--dt-card)); stroke: color-mix(in srgb, var(--dt-text2) 45%, transparent); stroke-width: 1; transition: fill .4s; }
.dt-icon path { fill: var(--state-icon-color, var(--dt-text2)); transition: fill .4s; }
.dt-dev.on .dt-dev-bg { fill: color-mix(in srgb, var(--c) 24%, var(--dt-card)); stroke: color-mix(in srgb, var(--c) 70%, transparent); }
.dt-dev.on .dt-icon path { fill: var(--c); }
.dt-dev.sel .dt-dev-bg { stroke: var(--dt-accent); stroke-width: 3; }
.dt-dev.unbound .dt-dev-bg { stroke-dasharray: 3 3; }
.dt-dev.unavail { opacity: .45; }
.dt-dev.v-light.on .dt-dev-bg { filter: drop-shadow(0 0 5px var(--c)); }
/* BLE-Loc devices: read-only live layer; markers glide between updates. */
.dt-ble-layer { pointer-events: none; }
.dt-ble-acc, .dt-ble { transition: transform .5s linear; }
.dt-ble-acc circle { fill: color-mix(in srgb, var(--dt-bleloc) 16%, transparent); stroke: color-mix(in srgb, var(--dt-bleloc) 65%, transparent); transition: r .5s linear; }
.dt-ble-acc.stale circle { fill: color-mix(in srgb, var(--dt-text2) 8%, transparent); stroke: color-mix(in srgb, var(--dt-text2) 60%, transparent); }
.dt-ble { pointer-events: auto; }
.dt-ble.linked { cursor: pointer; }
.dt-ble-bg { fill: color-mix(in srgb, var(--dt-bleloc) 24%, var(--dt-card)); stroke: var(--dt-bleloc); stroke-width: 2; filter: drop-shadow(0 1px 2px rgba(0,0,0,.3)); }
.dt-ble-icon { fill: var(--dt-bleloc); }
.dt-ble .dt-ble-name rect { stroke: color-mix(in srgb, var(--dt-bleloc) 55%, transparent); }
.dt-ble.stale { opacity: .8; }
.dt-ble.stale .dt-ble-bg { fill: var(--dt-card); stroke: var(--dt-text2); stroke-dasharray: 4 3; filter: none; }
.dt-ble.stale .dt-ble-icon { fill: var(--dt-text2); }
.dt-ble.stale .dt-ble-name rect { stroke: var(--dt-divider); stroke-dasharray: 4 3; }
@media (prefers-reduced-motion: reduce) { .dt-ble-acc, .dt-ble, .dt-ble-acc circle { transition: none; } }
.dt-pill rect { fill: var(--dt-card); fill-opacity: .94; stroke: var(--dt-divider); stroke-width: 1; }
.dt-pill text { fill: var(--dt-text); font-size: 10.5px; text-anchor: middle; font-weight: 500; }
.dt-spin { animation: dt-spin 1s linear infinite; transform-origin: 0 0; }
.dt-spin-slow { animation: dt-spin 4s linear infinite; transform-origin: 0 0; }
.dt-effects { pointer-events: none; }
.dt-flow { fill: none; stroke-width: 5; stroke-linecap: round; stroke-dasharray: 18 22; animation: dt-dash 1.1s linear infinite; opacity: .8; }
.dt-flow.cool { stroke: var(--dt-cool); }
.dt-flow.heat { stroke: var(--dt-heat); }
.dt-flow.fan { stroke: #94a3b8; }
.dt-heatwave { fill: none; stroke: var(--dt-heat); stroke-width: 4; stroke-linecap: round; stroke-dasharray: 10 14; animation: dt-dash 1.4s linear infinite; opacity: .75; }
.dt-fov { fill: rgba(100,116,139,.12); stroke: rgba(100,116,139,.35); stroke-width: 2; }
.dt-fov.on { fill: rgba(239,68,68,.14); stroke: rgba(239,68,68,.5); }
.dt-screen { fill: rgba(147,197,253,.22); }
.dt-pulse { fill: none; stroke: var(--c); stroke-width: 5; animation: dt-pulse 1.6s ease-out infinite; }
.dt-pulse.slow { animation-duration: 2.4s; }
.dt-pulse.delay { animation-delay: -1.2s; }
.dt-alarm { fill: color-mix(in srgb, var(--c) 25%, transparent); animation: dt-breathe .8s ease-in-out infinite; }
.dt-spray { fill: rgba(125,211,252,.18); stroke: rgba(56,189,248,.5); stroke-width: 3; stroke-dasharray: 6 10; }
.dt-jet { stroke: #38bdf8; stroke-width: 4; stroke-dasharray: 8 16; animation: dt-dash .7s linear infinite; }

.dt-pv-area { fill: rgba(30,58,138,.08); stroke: #1e3a8a; stroke-width: 2px; vector-effect: non-scaling-stroke; stroke-dasharray: 6 4; }
.dt-pv-mod { fill: #1e3a8a; stroke: #cbd5e1; stroke-width: 1px; vector-effect: non-scaling-stroke; }
.dt-pv-sun polygon { fill: var(--energy-solar-color, #ff9800); mix-blend-mode: screen; animation: dt-breathe 4s ease-in-out infinite; }
.dt-pv.sel .dt-pv-area { stroke: var(--dt-accent); stroke-width: 3px; }
.dt-line { cursor: pointer; }
.dt-pole { fill: #7c5a3a; stroke: #3f2d1d; stroke-width: 2px; vector-effect: non-scaling-stroke; }
.dt-line.overhead .dt-line-base { opacity: .9; stroke-dasharray: 18 6; }
.dt-fh { fill: none; stroke-width: 3; stroke-linejoin: round; pointer-events: none; }
.dt-fh.idle { stroke: color-mix(in srgb, var(--dt-heat) 30%, transparent); }
.dt-fh.heat { stroke: var(--dt-heat); stroke-dasharray: 14 10; animation: dt-dash 1.2s linear infinite; opacity: .85; }
.dt-fh.cool { stroke: var(--dt-cool); stroke-dasharray: 14 10; animation: dt-dash 1.2s linear infinite; opacity: .85; }
.dt-line-base { fill: none; stroke: var(--lc); stroke-linecap: round; stroke-linejoin: round; opacity: .55; }
.dt-line.under .dt-line-base { stroke-dasharray: 2 1.5; }
.dt-line.sel .dt-line-base { opacity: 1; filter: drop-shadow(0 0 2px var(--dt-accent)); }
.dt-line-flow { fill: none; stroke: var(--lc); stroke-linecap: round; filter: brightness(1.25); animation: dt-flowline 1.5s linear infinite; pointer-events: none; }
.dt-pill text { text-anchor: middle; }
.dt-pill.pv rect { stroke: var(--energy-solar-color, #ff9800); }
.dt-handle { fill: #fff; stroke: var(--dt-accent); stroke-width: 2px; vector-effect: non-scaling-stroke; cursor: move; }
.dt-handle.mid { fill: var(--dt-accent); opacity: .55; cursor: copy; }
.dt-handle.rot { fill: var(--dt-accent); cursor: grab; }
.dt-rotline { stroke: var(--dt-accent); }
.dt-draft { fill: none; stroke: var(--dt-accent); stroke-opacity: .55; stroke-linecap: square; }
.dt-draft-fill { fill: color-mix(in srgb, var(--dt-accent) 15%, transparent); stroke: var(--dt-accent); stroke-width: 2px; vector-effect: non-scaling-stroke; stroke-dasharray: 6 4; }
.dt-draft-pt { fill: var(--dt-accent); }
.dt-preview { fill: color-mix(in srgb, var(--dt-accent) 55%, transparent); }
.dt-snap { fill: none; stroke: #f59e0b; stroke-width: 2px; vector-effect: non-scaling-stroke; }

@keyframes dt-spin { to { transform: rotate(360deg); } }
@keyframes dt-dash { to { stroke-dashoffset: -40; } }
@keyframes dt-flowline { to { stroke-dashoffset: var(--period); } }
@keyframes dt-breathe { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
@keyframes dt-pulse { from { transform: scale(.2); opacity: .9; } to { transform: scale(1); opacity: 0; } }
@keyframes dt-anim-a { from { transform: rotate(calc(var(--a-from) * 1deg)); } to { transform: rotate(calc(var(--a) * 1deg)); } }
@keyframes dt-anim-s { from { transform: translateX(calc(var(--s-from) * 1px)); } to { transform: translateX(calc(var(--s) * 1px)); } }
`;
