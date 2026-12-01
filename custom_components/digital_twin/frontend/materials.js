// Procedural floor textures (one texture = 1 m × 1 m), shared by 2D and 3D.

export const FLOOR_MATERIALS = {
  "": "Plain colour",
  parquet: "Parquet (wood)",
  laminate: "Laminate",
  tiles: "Tiles",
  stone: "Natural stone",
  marble: "Marble",
  carpet: "Carpet",
  concrete: "Concrete / screed",
};

const cache = new Map();

// Small deterministic random generator so textures look the same every time.
function rng(seed) {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

function noise(g, size, rand, amount, alpha) {
  for (let i = 0; i < amount; i++) {
    const v = Math.floor(rand() * 255);
    g.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    g.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }
}

function draw(kind) {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const rand = rng(kind.length * 977 + 13);
  switch (kind) {
    case "parquet":
    case "laminate": {
      const boards = kind === "parquet" ? 6 : 4; // per metre
      const bw = size / boards;
      const base = kind === "parquet" ? [150, 104, 64] : [196, 162, 120];
      for (let col = 0; col < boards; col++) {
        let y = -rand() * size;
        while (y < size) {
          const len = size * (kind === "parquet" ? 0.45 + rand() * 0.3 : 1.2);
          const k = 0.85 + rand() * 0.3;
          g.fillStyle = `rgb(${base.map((v) => Math.min(255, Math.round(v * k))).join(",")})`;
          g.fillRect(col * bw, y, bw, len);
          // Grain.
          g.strokeStyle = "rgba(60,35,15,0.18)";
          g.lineWidth = 1;
          for (let i = 0; i < 5; i++) {
            const x = col * bw + rand() * bw;
            g.beginPath();
            g.moveTo(x, y);
            g.bezierCurveTo(x + 3, y + len * 0.3, x - 3, y + len * 0.6, x + 1, y + len);
            g.stroke();
          }
          g.fillStyle = "rgba(40,25,10,0.45)";
          g.fillRect(col * bw, y, bw, 1.5);
          y += len;
        }
        g.fillStyle = "rgba(40,25,10,0.35)";
        g.fillRect(col * bw, 0, 1.5, size);
      }
      break;
    }
    case "tiles": {
      g.fillStyle = "#d9d6d0";
      g.fillRect(0, 0, size, size);
      const n = 2; // 50 cm tiles
      const t = size / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const k = 0.94 + rand() * 0.08;
          g.fillStyle = `rgb(${[232, 229, 223].map((v) => Math.round(v * k)).join(",")})`;
          g.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
        }
      }
      noise(g, size, rand, 900, 0.05);
      break;
    }
    case "stone": {
      g.fillStyle = "#8f8a80";
      g.fillRect(0, 0, size, size);
      // Ashlar pattern of irregular slabs.
      let y = 0;
      while (y < size) {
        const h = 40 + rand() * 50;
        let x = -rand() * 60;
        while (x < size) {
          const w = 50 + rand() * 70;
          const k = 0.8 + rand() * 0.35;
          g.fillStyle = `rgb(${[176, 166, 148].map((v) => Math.round(v * k)).join(",")})`;
          g.fillRect(x + 2, y + 2, w - 4, h - 4);
          x += w;
        }
        y += h;
      }
      noise(g, size, rand, 1500, 0.08);
      break;
    }
    case "marble": {
      g.fillStyle = "#eeece8";
      g.fillRect(0, 0, size, size);
      g.strokeStyle = "rgba(120,120,130,0.35)";
      for (let i = 0; i < 7; i++) {
        g.lineWidth = 0.5 + rand() * 1.5;
        g.beginPath();
        let x = rand() * size;
        let y = 0;
        g.moveTo(x, y);
        while (y < size) {
          x += (rand() - 0.5) * 40;
          y += 20 + rand() * 30;
          g.lineTo(x, y);
        }
        g.stroke();
      }
      g.fillStyle = "rgba(150,150,150,0.4)";
      g.fillRect(size / 2 - 0.5, 0, 1, size);
      g.fillRect(0, size / 2 - 0.5, size, 1);
      break;
    }
    case "carpet": {
      g.fillStyle = "#7d8a9c";
      g.fillRect(0, 0, size, size);
      noise(g, size, rand, 6000, 0.12);
      break;
    }
    case "concrete": {
      g.fillStyle = "#a9a7a2";
      g.fillRect(0, 0, size, size);
      noise(g, size, rand, 4000, 0.1);
      for (let i = 0; i < 20; i++) {
        g.fillStyle = `rgba(80,80,80,${0.05 + rand() * 0.08})`;
        g.beginPath();
        g.arc(rand() * size, rand() * size, 2 + rand() * 14, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    default:
      return null;
  }
  return c;
}

/** Canvas for a floor material (cached), or null for plain colour. */
export function floorCanvas(kind) {
  if (!kind) return null;
  if (!cache.has(kind)) cache.set(kind, draw(kind));
  return cache.get(kind);
}

/** SVG <pattern> definitions for all materials used in the plan (1 m per tile). */
export function floorPatternDefs(kinds) {
  return [...kinds]
    .filter((k) => floorCanvas(k))
    .map(
      (k) =>
        `<pattern id="dt-floor-${k}" width="100" height="100" patternUnits="userSpaceOnUse"><image href="${floorCanvas(k).toDataURL("image/jpeg", 0.85)}" width="100" height="100"/></pattern>`
    )
    .join("");
}
