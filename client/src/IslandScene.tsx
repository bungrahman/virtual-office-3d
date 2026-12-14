// IslandScene — the BungRahman office island + a smaller second island
// across the sea, joined by the Barelang Bridge (owner, 2026-12-13:
// "2 pulau nyambung jembatan Barelang", everything proportional to the
// main island).
//
// Design rules locked by the owner:
// - The MAIN island is untouched: office, Mess, Mushala, parking, pier,
//   plaza fountain, footpaths, zebra crossings, employee routes and the
//   daily prayer/sleep cycle all stay exactly where they were.
// - The SECOND island (east, across the sea) carries the Batam
//   landmarks: Masjid Sultan Mahmud Riayat Syah (white, big + small
//   domes, blue-ringed minaret, plaza, colourful name letters facing
//   the bridge) and the WELCOME TO BATAM hill facing the main island.
//   The Mushala on the main island remains the daily prayer place; the
//   masjid is a landmark the CEO can visit.
// - The Barelang Bridge (TWO A-frame main pylons + fan cables from
//   both, like the real Barelang — owner correction 2026-12-14:
//   "jembatan barelang nya 2 tiang utama loh, bukan 1") connects the ring
//   road's east point to the second island; its deck is walkable and
//   drivable in Jelajah (grounding + railing collision on the deck).
// - ROUNDED everything: the island edge is a smooth organic blob curve,
//   road/plaza/path shapes are curved, buildings use rounded boxes.
// - Characters have BIG Kacaurus-style heads: large rounded-square matte
//   heads, tiny simple faces, short blocky bodies — no studs, no gloss.

import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { daylightAt } from "./daylight";

export type SceneEmployee = {
  id: number;
  name: string;
  role: string;
  presetKey: string;
  zone: string;
  bedNumber: number | null;
  color: string;
  status: string;
  muslim: boolean;
};

export type SceneMessage = {
  id: number;
  sender: string;
  employeeId: number | null;
  text: string;
  createdAt: string;
};

export type CameraMode = "orbit" | "jelajah";
export type FocusZone = "pulau" | "kantor" | "mess" | "parkir" | "dermaga" | "barelang";
export type VehicleKind = "car" | "moto";

type Props = {
  employees: SceneEmployee[];
  messages: SceneMessage[];
  mode: CameraMode;
  driving: boolean;
  driveVehicle: VehicleKind | null;
  panDrag: boolean;
  focusZone: FocusZone;
  focusNonce: number;
  selectedId: number | null;
  keysRef: RefObject<Set<string>>;
  onSelectEmployee: (id: number) => void;
  onClock: (text: string) => void;
  onNearVehicle: (v: VehicleKind | null) => void;
};

// ---------------------------------------------------------------------------
// Layout constants (single island, centre 0,0; road ring radius 38).
// WIDENED (owner: "perlebar lagi pulaunya"): island base radius
// 46 -> 58 and ring-road radius 30 -> 38, so the asphalt ring, the
// dirt footpath network and every building get real grass gaps
// instead of crowding/overlapping. Buildings keep their positions
// (all interiors, furniture spots, walls and door routes unchanged);
// the ring moving out is what buys the clearance: building -> asphalt
// gap grows by 8 everywhere, and every beach prop that used to sit in
// the OLD road band was re-audited against the NEW band (35.4..41.6).
// ---------------------------------------------------------------------------

export const OFFICE_POS = { x: -13, z: -4 };
export const MESS_POS = { x: 14, z: -8 };
export const PARKING_POS = { x: 12, z: 13 };
export const ROAD_R = 38;

/**
 * The central plaza ("bundaran") in front of the office: every footpath
 * branch meets on this disc, and the tiered fountain (owner: "tambahin
 * Pancuran di tengah-tengah bundaran ini") now stands at its exact
 * centre. Basin outer radius 2.2 leaves a ~3.4-wide walking ring
 * between the rim and the plaza edge (r 5.6); routed walkers arc around
 * it on the walk ring (r 3.1, see aroundFountain) instead of crossing
 * through the water the way the old centre hub waypoint did.
 */
export const PLAZA = { x: -7, z: 9, r: 5.6 };
export const FOUNTAIN = { x: -7, z: 9, basinR: 2.2, walkR: 3.1 };

/** Organic blob factor shared by both islands — smooth, no corners. */
function blobFactor(theta: number): number {
  return (
    1 +
    0.08 * Math.sin(2 * theta + 1.3) +
    0.05 * Math.sin(3 * theta + 0.5) +
    0.04 * Math.cos(5 * theta)
  );
}

/** Organic blob radius of the main island at angle theta. */
export function islandRadius(theta: number): number {
  return 58 * blobFactor(theta);
}

function blobPoints(radiusOffset: number, segments = 96): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const r = islandRadius(t) + radiusOffset;
    pts.push(new THREE.Vector2(Math.cos(t) * r, Math.sin(t) * r));
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Second island + Barelang Bridge (owner: "2 pulau nyambung jembatan
// Barelang", proportional to the main island). The second island sits
// EAST across the sea: centre (108, -2), base radius 26 — a little
// under half the main island's 58, so it reads as the smaller partner
// landmass, not a rival. Its west sand edge lands at x ~79, the main
// island's east sand edge at x ~64: ~15 units of open sea between the
// shores for the bridge to cross. The bridge axis is the straight east
// ray z = 0 out of the ring road's east point (38, 0) — near the
// parking lot, clear of the pier (south), the lighthouse (north-east)
// and every footpath/zebra on the main island. Nothing on the main
// island moves; the only main-island change is the approach road
// leaving the ring at its east point and the sea-viewpoint bench
// stepping aside for that corridor.
// ---------------------------------------------------------------------------

export const ISLE2 = { x: 108, z: -2, r: 26 };

/** Organic blob radius of the second island at angle theta (local). */
export function isle2Radius(theta: number): number {
  return ISLE2.r * blobFactor(theta + 0.9);
}

function blobPoints2(radiusOffset: number, segments = 80): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const r = isle2Radius(t) + radiusOffset;
    pts.push(new THREE.Vector2(Math.cos(t) * r, Math.sin(t) * r));
  }
  return pts;
}

/**
 * Bridge geometry, one source of truth for the builder, groundY and
 * every collision check: deck along z = 0 from the approach road
 * (x 34) to the second island's roundabout (x 104), asphalt half-width
 * 2.8 with a 1.0 sidewalk each side (deck edge |z| = 3.8, railing at
 * 3.65). TWO A-frame main pylons stand over the sea span at x 66 and
 * x 78 (owner correction 2026-12-14: Barelang asli 2 tiang utama),
 * legs in the water outside the deck straddling the road, fan cables
 * from BOTH pylons meeting at the mid-span anchor x 72.
 */
export const BRIDGE = {
  z: 0,
  x0: 34,
  x1: 104,
  asphaltHalf: 2.8,
  deckHalf: 3.8,
  railZ: 3.65,
  pylonXs: [66, 78],
  pylonTopY: 19.5,
  deckTopY: 4.4,
};

/**
 * Deck surface height along the bridge: flat approach at road level,
 * a smooth ramp up from the main island's beach grass, a flat span
 * over the sea, then a ramp back down onto the second island. The
 * ramps are smoothstepped so feet/wheels ease onto the grade.
 */
export function bridgeDeckY(x: number): number {
  const smooth = (a: number, b: number, v: number) => {
    const t = THREE.MathUtils.clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  if (x <= 48) return 1.54;
  if (x < 64) return 1.54 + (BRIDGE.deckTopY - 1.54) * smooth(48, 64, x);
  if (x <= 82) return BRIDGE.deckTopY;
  if (x < 97) return BRIDGE.deckTopY - (BRIDGE.deckTopY - 1.54) * smooth(82, 97, x);
  return 1.54;
}

/** Masjid Sultan Mahmud Riayat Syah footprint (facade faces WEST). */
export const MASJID = { x: 114, z: -9.5, w: 10.5, d: 23, wallH: 3.4 };
/** WELCOME TO BATAM hill on the second island's south side. */
export const WELCOME_HILL = { x: 113, z: 12.5, rx: 12.5, rz: 12, baseY: 1.5, height: 6.4 };

/** Height of the Welcome hill surface at (x, z); plain ground outside. */
export function welcomeHillY(x: number, z: number): number {
  const dx = (x - WELCOME_HILL.x) / WELCOME_HILL.rx;
  const dz = (z - WELCOME_HILL.z) / WELCOME_HILL.rz;
  const f = dx * dx + dz * dz;
  if (f >= 1) return 1.5;
  return WELCOME_HILL.baseY + WELCOME_HILL.height * Math.sqrt(1 - f);
}

/**
 * True when (x, z) is land the CEO may stand on: the main island
 * (existing margin), the bridge deck corridor, or the second island.
 * Over the sea anywhere else is blocked — nobody walks on water, and
 * the deck railing bound (|z| <= 3.3 for a body centre) is what keeps
 * the CEO from stepping off the side of the bridge.
 */
export function walkableGround(x: number, z: number): boolean {
  const r = Math.hypot(x, z);
  if (r <= islandRadius(Math.atan2(z, x)) - 4.5) return true;
  if (x >= 33 && x <= 106 && Math.abs(z - BRIDGE.z) <= 3.3) return true;
  const dx = x - ISLE2.x;
  const dz = z - ISLE2.z;
  const r2 = Math.hypot(dx, dz);
  if (r2 <= isle2Radius(Math.atan2(dz, dx)) - 3.4) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Hill (north side) + tunnel through it
// ---------------------------------------------------------------------------

/** Ellipsoid hill the ring road tunnels through. rx/rz are world radii. */
export const HILL = { x: -2, z: -33, rx: 17, rz: 13.5, baseY: 1.5, height: 5.2 };

/** Height of the hill surface at (x, z); plain ground level outside it. */
export function hillSurfaceY(x: number, z: number): number {
  const dx = (x - HILL.x) / HILL.rx;
  const dz = (z - HILL.z) / HILL.rz;
  const f = dx * dx + dz * dz;
  if (f >= 1) return 1.5;
  return HILL.baseY + HILL.height * Math.sqrt(1 - f);
}

/** Arc of the ring road (atan2 angles) covered by the tunnel. Set by buildTunnel. */
export const TUNNEL_ARC = { a0: -2.05, a1: -1.1 };

/**
 * True when (x, z) is inside the hill mass and NOT inside the tunnel
 * corridor — used to keep the owner avatar and the driven car from
 * clipping through the hillside; the only way through is the tunnel.
 */
export function hillBlocked(x: number, z: number): boolean {
  const dx = (x - HILL.x) / (HILL.rx - 1.1);
  const dz = (z - HILL.z) / (HILL.rz - 1.1);
  if (dx * dx + dz * dz >= 1) return false;
  const r = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  const inCorridor =
    a >= TUNNEL_ARC.a0 - 0.02 && a <= TUNNEL_ARC.a1 + 0.02 && Math.abs(r - ROAD_R) < 3.3;
  return !inCorridor;
}

// ---------------------------------------------------------------------------
// Ground height — the ONE source of truth for where feet/wheels touch.
// Every mover (owner avatar, NPCs, driven vehicles) samples this instead
// of a hardcoded Y, so nobody floats above the grass or sinks into a
// floor: building floors sit at 1.72/1.73, the parking slab at 1.54, the
// ring road at 1.52, open ground at 1.5, the hill surface rises, and the
// tunnel corridor keeps road height.
// ---------------------------------------------------------------------------

export function groundY(x: number, z: number): number {
  // Barelang Bridge deck + approach road + second-island road/plaza:
  // checked FIRST so the deck height wins over the ring-road band and
  // the plain-grass fallthrough wherever the corridor crosses them.
  if (x >= 33 && x <= 106 && Math.abs(z - BRIDGE.z) <= 3.45) {
    const deck = bridgeDeckY(x);
    // Sidewalks sit one step above the asphalt on the elevated span.
    return Math.abs(z - BRIDGE.z) > BRIDGE.asphaltHalf && deck > 1.6 ? deck + 0.12 : deck;
  }
  if (Math.hypot(x - 104, z) < 4.6) return 1.54; // second-island roundabout
  if (x > 99.8 && x < MASJID.x - MASJID.w / 2 && z > -20.2 && z < 1.2) return 1.66; // masjid plaza
  if (x > MASJID.x - MASJID.w / 2 && x < MASJID.x + MASJID.w / 2 && z > MASJID.z - MASJID.d / 2 && z < MASJID.z + MASJID.d / 2) return 1.72; // masjid hall floor
  {
    const wy = welcomeHillY(x, z);
    if (wy > 1.5) return wy; // Welcome hill slope (climbable on foot)
  }
  if (x > -22 && x < -4 && z > -9.5 && z < 1.5) return 1.72; // office floor
  if (x > 7.5 && x < 20.5 && z > -12.5 && z < -3.5) return 1.72; // Mess floor
  if (x > -22.2 && x < -15.8 && z > 12.9 && z < 18.1) return 1.73; // musholla floor
  if (x > -23.2 && x < -14.8 && z > 11.8 && z < 19.2) return 1.57; // musholla stone pad
  if (Math.hypot(x - 21.5, z - 8.5) < 1.7) return 1.68; // security post floor
  if (Math.hypot(x - 23.5, z + 3.5) < 2.7) return 1.66; // warehouse floor
  if (Math.hypot(x + 23, z - 4) < 2.1) return 1.88; // gazebo floor
  if (x > 5.75 && x < 18.25 && z > 8.75 && z < 17.25) return 1.54; // parking slab
  if (Math.hypot(x + 7, z - 9) < 5.6) return 1.53; // plaza
  if (Math.hypot(x + 5, z - 21) < 5.55) return 1.53; // field
  // Pier deck: centreline from (7.02, 43.44) heading (0.16, 0.99).
  {
    const px = x - 7.02;
    const pz = z - 43.44;
    const along = px * 0.16 + pz * 0.99;
    const side = Math.abs(px * 0.99 - pz * 0.16);
    if (along > -0.5 && along < 15 && side < 1.7) return 1.84;
  }
  const r = Math.hypot(x, z);
  if (Math.abs(r - ROAD_R) < 2.6) return 1.52; // ring road (incl. tunnel floor)
  const hy = hillSurfaceY(x, z);
  if (hy > 1.5) return hy; // hillside rises above plain ground
  return 1.5;
}

// ---------------------------------------------------------------------------
// Round obstacles (trees, lamps, benches, parked vehicles, tanks…).
// Characters are pushed out of these circles; the driven vehicle treats
// them as solid. Positions mirror the builders exactly.
// ---------------------------------------------------------------------------

export const OBSTACLES: { x: number; z: number; r: number }[] = [
  // Palms & leafy trees (trunks). PROP AUDIT (owner screenshot: a bench
  // standing ON the ring road by the parking zebra): every entry here
  // was re-checked by radius against the road band (27.4..32.6) and
  // against every footpath polyline. Moved off the asphalt/edge ring:
  // palm (-30,-14)->(-31.5,-15), palm (-20,26)->(-21.5,27.5),
  // palm (33,4)->(34.5,4.5), leafy tree (-26,8)->(-20.5,8.6) (trunk
  // overlapped the inner asphalt edge; two nearer replacement spots
  // sat on a ring street lamp and on the musholla solar array), swing
  // tree (-31,-6)->(-34,-8) (trunk AND swing seat stood over the road).
  // WIDENED re-audit: every beach tree that stood at radius
  // 33.8..38.6 sat inside the NEW road band (35.4..41.6) once the ring
  // moved out; all of them were pushed to radius ~45..48 on the beach
  // grass (trunk edge >= 3.4 clear of the asphalt edge ring at 41.6).
  ...[[-46, 8], [-42, -20], [-29, 37], [35, 32], [46, 6], [38, -27], [15, 43], [-11, 45], [44, 17], [-47, -5], [24, -40], [-32, -35],
      [-38, 25], [13, -19], [24, 2], [8, 24], [19, -17], [-37, -26], [36, 29], [2, -14], [-20.5, 8.6], [-45, -10.5]]
    .map(([x, z]) => ({ x: x as number, z: z as number, r: 0.5 })),
  // Street lamps on the ring + garden lamps.
  ...Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    return { x: Math.cos(a) * (ROAD_R - 3.4), z: Math.sin(a) * (ROAD_R - 3.4), r: 0.32 };
  }),
  ...[[-8.2, 15.8], [5.6, 24.6], [8, 6], [-16, 3.2], [21, 1.5], [16, 20.5]].map(([x, z]) => ({ x: x as number, z: z as number, r: 0.32 })),
  // Benches, bins, direction signs.
  // NOTE: the bench that stood at (-10, 12.5) overlapped the garden
  // lamp at (-10, 13.8) — their obstacle circles intersect, and the
  // plaza -> musholla footpath ran through the lens between them, a
  // two-circle trap with no way through (stall point (-10.57, 13.59)).
  // PROP AUDIT moves: bench (24, 16) stood ON the ring road beside the
  // parking zebra (radius 28.8 — the owner's "kursi di tengah jalan"
  // screenshot) -> now on the grass south of the parking slab at
  // (17.5, 18.5), facing the sea. Bench (-6.5, 13.5) sat ON the plaza
  // disc -> now on the grass between the plaza and the parking path at
  // (4.5, 9.5), facing the plaza. Bench (-28.5, 17.5) reached radius
  // 32.5, its end on the road edge ring -> now on the west beach grass
  // (-31.5, 16.5). Bins: (-12.5, 10.8) overhung the plaza disc ->
  // (-13.2, 11.2); (19.3, 9.3) sat on the security-post path end ->
  // (22.9, 6.2) beside the post; (-15.2, 22.3) reached radius 27.5 ->
  // (-14.6, 21.4).
  ...[[4.5, 9.5], [7.6, 20.8], [17.5, 18.5], [-40, 21]].map(([x, z]) => ({ x: x as number, z: z as number, r: 0.95 })),
  ...[[-13.2, 11.2], [22.9, 6.2], [-14.6, 21.4], [20.8, -1.5]].map(([x, z]) => ({ x: x as number, z: z as number, r: 0.5 })),
  { x: -5.5, z: 4.5, r: 0.4 },
  { x: 17, z: 6.5, r: 0.4 },
  { x: 6.6, z: 16.6, r: 0.35 }, // parking sign post
  // Barrier gate base at the parking entry (east of the slab, clear
  // of the drivable car's bay — see buildInfra).
  { x: 18.4, z: 10.0, r: 0.45 },
  // Wudhu station (east side of the musholla), solar array, water tank.
  { x: -12.8, z: 12.8, r: 1.05 },
  // Ground solar array BEHIND the musholla (north of its back wall).
  // It used to stand at z 12.2, x -13.6..-9.4 — right across the
  // plaza -> musholla footpath, with hub waypoint (-9, 11.5) inside the
  // (-9.4, 12.2) panel's circle: the closest anyone could ever get to
  // that waypoint was 0.374, above the 0.35 waypoint-pop threshold, so
  // every prayer/gazebo trip stalled there forever ("karyawan nyangkut").
  { x: -17.5, z: 11.4, r: 0.9 },
  { x: -19.6, z: 11.4, r: 0.9 },
  { x: -21.7, z: 11.4, r: 0.9 },
  { x: 22.8, z: -11.6, r: 1.35 }, // water tank (cap edge used to reach radius 27.5, over the asphalt)
  { x: 35, z: -32, r: 3.4 }, // lighthouse base (moved out with the widened shore)
  { x: 7.76, z: 56.49, r: 0.3 }, // pier-end lamp post (deck corner, off the walking centre line)
  { x: -37, z: 27, r: 1.8 }, // campfire ring
  // Parked vehicles (static): three cars, bicycle. The drivable car and
  // motorcycle are checked dynamically — they can move. Radius 1.25
  // (was 1.85): at 1.85 the neighbouring parked car's circle plus the
  // driven car's radius (1.55) swallowed the orange car's own bay, so
  // it could never drive out of the parking lot (Barelang drive sim).
  { x: 12 - 4.4, z: 13 - 1.4, r: 1.25 },
  { x: 12 - 1.5, z: 13 - 1.4, r: 1.25 },
  { x: 12 + 1.4, z: 13 - 1.4, r: 1.25 },
  { x: 12 - 5.9, z: 13 + 1.8, r: 0.75 }, // bicycle (was stacked on the PARKIR sign post at (6.6, 16.6))
  // Security post (solid hut; the guard's spot is in front of it).
  { x: 21.5, z: 8.5, r: 1.9 },
  // MBG delivery-bay sign post + food crates (grass inside the bay,
  // clear of the ring, both zebras and every footpath).
  { x: 25.0, z: -19.4, r: 0.35 },
  { x: 27.7, z: -15.9, r: 0.8 },
  // Fountain basin at the plaza centre: solid for NPCs, the CEO on
  // foot, the cat and any driven vehicle that reaches the plaza.
  // Routed walkers never aim at it (aroundFountain arcs them around
  // the r 3.1 walk ring); this circle is what stops free movement
  // (Jelajah / driving) at the rim instead of in the water.
  { x: FOUNTAIN.x, z: FOUNTAIN.z, r: FOUNTAIN.basinR + 0.05 },
  // Barelang Bridge + second island solids. Pylon legs stand in the sea
  // OUTSIDE the deck (|z| 5.2 at the waterline, ~4.8 at deck level) and
  // the fan cables anchor outside the railing (|z| 3.85), so the
  // walkable/driving corridor never reaches them — these circles are
  // the belt-and-braces that keep even a sliding mover honest.
  ...BRIDGE.pylonXs.flatMap((px) => [
    { x: px, z: -4.9, r: 0.85 },
    { x: px, z: 4.9, r: 0.85 },
  ]),
  // Gantry sign posts flanking the approach road.
  { x: 45, z: -4.1, r: 0.4 },
  { x: 45, z: 4.1, r: 0.4 },
  // Bridge deck lamps just outside the railing line.
  ...[56, 72, 88].flatMap((lx) => [
    { x: lx, z: -3.55, r: 0.28 },
    { x: lx, z: 3.55, r: 0.28 },
  ]),
  // Masjid minaret base + plaza palms.
  { x: 110.5, z: -19, r: 1.7 },
  { x: 101.5, z: -18.5, r: 0.5 },
  { x: 100.8, z: -4.5, r: 0.5 }, // plaza palm, clear of the roundabout exit lane
  { x: 104, z: 0, r: 1.3 }, // roundabout centre island + palm
  // Second-island palms/trees (trunks), clear of road, plaza and hill.
  ...[[92, 13], [94, -16], [126, 7], [128, -15], [127, 12], [95, 19]]
    .map(([x, z]) => ({ x: x as number, z: z as number, r: 0.5 })),
];

/**
 * The island cat's patrol loop: footpaths, plaza, gazebo garden,
 * musholla path, field spur, and one indoor leg into the Mess through
 * its open front door (in and back out the same way). Points with a
 * pause are shade spots where it sits/curls for a while. The old cat
 * steered in straight lines between five scattered spots — (24,-6) to
 * (10,-13.5) to (-24,10) — straight through the warehouse, the Mess
 * back wall and the office, with no collision at all ("kucing tembus
 * dinding"). It now walks the same path network as everyone else and
 * every step goes through the same wall/obstacle resolvers.
 */
export const CAT_ROUTE: { x: number; z: number; pause: number }[] = [
  { x: 10, z: -1.8, pause: 0 },
  { x: 11, z: -1.6, pause: 0 },
  { x: 11, z: -3.55, pause: 0 }, // Mess front door (open colonnade)
  { x: 11.3, z: -6.9, pause: 8 }, // inside, south aisle shade
  { x: 11, z: -3.55, pause: 0 },
  { x: 11, z: -1.6, pause: 0 },
  { x: 10, z: -1.8, pause: 0 },
  { x: 5, z: 1, pause: 0 },
  { x: -1, z: 5, pause: 0 },
  // Plaza crossing arcs AROUND the fountain on its walk ring (r 3.1):
  // in from the Mess branch, pause on the north ring beside the
  // pancuran, out the gazebo branch. The old route paused at the
  // exact centre (-7, 9) — inside the basin now.
  { x: -4.42, z: 7.28, pause: 0 },
  { x: -6.2, z: 6.0, pause: 6 }, // plaza ring, curled up by the fountain
  { x: -8.31, z: 6.19, pause: 0 },
  { x: -9.98, z: 8.24, pause: 0 },
  { x: -12, z: 7.6, pause: 0 },
  { x: -17, z: 6.4, pause: 0 },
  { x: -20.4, z: 5.6, pause: 0 },
  { x: -22.4, z: 4.8, pause: 10 }, // gazebo shade, curled up
  { x: -20.4, z: 5.6, pause: 0 },
  { x: -17, z: 6.4, pause: 0 },
  { x: -12, z: 7.6, pause: 0 },
  { x: -9.98, z: 8.24, pause: 0 }, // fountain walk ring, west side
  { x: -10.1, z: 9, pause: 0 },
  { x: -8.94, z: 11.42, pause: 0 },
  { x: -9, z: 11.5, pause: 0 },
  { x: -11, z: 15, pause: 0 },
  { x: -13.8, z: 18.4, pause: 0 },
  { x: -16.6, z: 19.7, pause: 6 }, // musholla door terrace (outside)
  { x: -13.8, z: 18.4, pause: 0 },
  { x: -11, z: 15, pause: 0 },
  { x: -9, z: 11.5, pause: 0 },
  { x: -8.94, z: 11.42, pause: 0 }, // fountain walk ring, south side
  { x: -7, z: 12.1, pause: 0 },
  { x: -4.81, z: 11.19, pause: 0 },
  { x: -3.5, z: 12.5, pause: 0 },
  { x: 0.6, z: 17.2, pause: 0 },
  { x: 1.0, z: 21.6, pause: 0 },
  { x: 0.3, z: 20.6, pause: 8 }, // field edge
  { x: 1.0, z: 21.6, pause: 0 },
  { x: 0.6, z: 17.2, pause: 0 },
  { x: -3.5, z: 12.5, pause: 0 },
  { x: -4.81, z: 11.19, pause: 0 }, // fountain walk ring, east side
  { x: -3.9, z: 9, pause: 0 },
  { x: -4.42, z: 7.28, pause: 0 },
  { x: -1, z: 5, pause: 0 },
  { x: 5, z: 1, pause: 0 },
  { x: 9, z: -1, pause: 10 }, // Mess front shade, curled up
];

/**
 * One cat step toward a target with the SAME collision discipline as
 * the employees/CEO: wall segments slide, obstacle circles push out,
 * the hillside and island edge block. Returns the new position plus
 * how far it actually moved vs intended, so the caller can detect a
 * blocked cat and re-route instead of letting it push at a wall.
 */
export function stepCat(
  px: number,
  pz: number,
  tx: number,
  tz: number,
  dt: number,
): { x: number; z: number; moved: number; intended: number } {
  const dist = Math.hypot(tx - px, tz - pz);
  if (dist < 0.001 || dt <= 0) return { x: px, z: pz, moved: 0, intended: 0 };
  const step = Math.min(dist, dt * 1.7);
  let nx = px + ((tx - px) / dist) * step;
  let nz = pz + ((tz - pz) / dist) * step;
  [nx, nz] = resolveWalls(px, pz, nx, nz, 0.18);
  [nx, nz] = resolveObstacles(nx, nz, 0.18);
  if (hillBlocked(nx, nz)) {
    nx = px;
    nz = pz;
  }
  const rr = Math.hypot(nx, nz);
  if (rr > islandRadius(Math.atan2(nz, nx)) - 4.5) {
    nx = px;
    nz = pz;
  }
  return { x: nx, z: nz, moved: Math.hypot(nx - px, nz - pz), intended: step };
}

/** Push a character at (nx, nz) out of every obstacle circle. */
export function resolveObstacles(nx: number, nz: number, rad: number): [number, number] {
  for (const o of OBSTACLES) {
    const dx = nx - o.x;
    const dz = nz - o.z;
    const d = Math.hypot(dx, dz);
    const min = o.r + rad;
    if (d < min) {
      if (d < 0.001) {
        nx = o.x + min;
      } else {
        nx = o.x + (dx / d) * min;
        nz = o.z + (dz / d) * min;
      }
    }
  }
  return [nx, nz];
}

// ---------------------------------------------------------------------------
// Roof cutaway registry. A roof is SOLID by default and fades ONLY while
// one of these is true for THAT building (owner rule: "atap kantor selalu
// terbuka" was the bug — the old owner-inside check had no mode gate, so
// the CEO sitting at his desk in ORBIT mode kept the office roof faded
// all day, and the camera threshold radius*2.1 fired on ordinary views):
//   1. zone focus: orbit mode with this building's zone selected;
//   2. owner inside: JELAJAH mode only, CEO within the building radius —
//      in orbit mode the CEO's daily routine (desk/bed/prayer) must NOT
//      open roofs, or they would be open most of the day;
//   3. camera very close ABOVE the building: 3D distance < radius*1.35
//      AND camera higher than roof centre + 1.5 (a low street-level view
//      from outside never fades a roof). Hysteresis: once near, the
//      camera must back out past radius*1.6 (or drop below the roof
//      line) before the roof counts as far again — no boundary flicker.
// When none holds, opacity lerps back to 1 — roofs always restore.
// ---------------------------------------------------------------------------

type Cutaway = {
  id: string;
  roof: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
  mats: THREE.MeshStandardMaterial[];
  opacity: number;
  camNear: boolean;
};

const CUTAWAYS: Cutaway[] = [];

function registerCutaway(roof: THREE.Object3D, id: string, center: THREE.Vector3, radius: number) {
  const mats: THREE.MeshStandardMaterial[] = [];
  roof.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const m = o.material as THREE.MeshStandardMaterial;
      if (m && "opacity" in m) {
        m.transparent = true;
        mats.push(m);
      }
    }
  });
  CUTAWAYS.push({ id, roof, center, radius, mats, opacity: 1, camNear: false });
}

const FOCUS_CUTAWAY: Record<FocusZone, string | null> = {
  pulau: null,
  kantor: "office",
  mess: "mess",
  parkir: "post",
  dermaga: null,
  barelang: null,
};

// ---------------------------------------------------------------------------
// Small builders
// ---------------------------------------------------------------------------

function mat(color: number, roughness = 0.85, metalness = 0): THREE.Material {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function rbox(
  w: number,
  h: number,
  d: number,
  color: number,
  radius = 0.04,
  roughness = 0.85,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, h / 2.01)),
    mat(color, roughness),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  color: number,
  seg = 14,
  roughness = 0.85,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(rt, rb, h, seg),
    mat(color, roughness),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function textTexture(
  text: string,
  opts: {
    w?: number;
    h?: number;
    font?: string;
    fg?: string;
    bg?: string | null;
    radius?: number;
  } = {},
): THREE.CanvasTexture {
  const w = opts.w ?? 512;
  const h = opts.h ?? 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g) {
    if (opts.bg) {
      g.fillStyle = opts.bg;
      const r = opts.radius ?? 24;
      g.beginPath();
      g.roundRect(0, 0, w, h, r);
      g.fill();
    }
    g.fillStyle = opts.fg ?? "#ffffff";
    g.font = opts.font ?? `800 ${Math.floor(h * 0.52)}px "Plus Jakarta Sans", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, w / 2, h / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

function signPlane(
  text: string,
  w: number,
  h: number,
  bg: string,
  fg = "#ffffff",
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      map: textTexture(text, { bg, fg, w: 512, h: Math.round(512 * (h / w)) }),
      transparent: true,
    }),
  );
  return mesh;
}

// ---------------------------------------------------------------------------
// Terrain: sea, sand island, grass top, gentle hill — all rounded
// ---------------------------------------------------------------------------

function buildTerrain(scene: THREE.Scene, animated: { foam: THREE.Mesh[] }) {
  // Sea — one huge disc, nothing else out there.
  const sea = new THREE.Mesh(
    new THREE.CircleGeometry(240, 48),
    new THREE.MeshStandardMaterial({
      color: 0x0b5563,
      roughness: 0.35,
      metalness: 0.1,
    }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(30, -0.55, 0); // centred between the two islands
  sea.receiveShadow = true;
  sea.name = "seaSurface";
  scene.add(sea);

  // Sand island body: extruded blob with a big bevel = soft rounded shore.
  const sandShape = new THREE.Shape(blobPoints(0));
  const sandGeo = new THREE.ExtrudeGeometry(sandShape, {
    depth: 1.1,
    bevelEnabled: true,
    bevelThickness: 0.9,
    bevelSize: 2.6,
    bevelSegments: 4,
    curveSegments: 8,
  });
  const sand = new THREE.Mesh(sandGeo, mat(0xe8cf9f, 0.95));
  sand.rotation.x = Math.PI / 2;
  sand.position.y = 0.55;
  sand.receiveShadow = true;
  scene.add(sand);

  // Grass top: smaller blob, thin extrusion with bevel.
  const grassShape = new THREE.Shape(blobPoints(-5.2));
  const grassGeo = new THREE.ExtrudeGeometry(grassShape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 1.4,
    bevelSegments: 3,
    curveSegments: 8,
  });
  const grass = new THREE.Mesh(grassGeo, mat(0x57a773, 0.95));
  grass.rotation.x = Math.PI / 2;
  grass.position.y = 1.3;
  grass.receiveShadow = true;
  scene.add(grass);

  // Second island: same sand-bevel + grass-top recipe, scaled down
  // (base radius 26 vs the main island's 58) and set east across the
  // sea. Same shore heights, so groundY's plain 1.5 holds there too.
  const sand2 = new THREE.Mesh(
    new THREE.ExtrudeGeometry(new THREE.Shape(blobPoints2(0)), {
      depth: 1.1,
      bevelEnabled: true,
      bevelThickness: 0.9,
      bevelSize: 2.2,
      bevelSegments: 4,
      curveSegments: 8,
    }),
    mat(0xe8cf9f, 0.95),
  );
  sand2.rotation.x = Math.PI / 2;
  sand2.position.set(ISLE2.x, 0.55, ISLE2.z);
  sand2.receiveShadow = true;
  scene.add(sand2);
  const grass2 = new THREE.Mesh(
    new THREE.ExtrudeGeometry(new THREE.Shape(blobPoints2(-4.2)), {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.18,
      bevelSize: 1.2,
      bevelSegments: 3,
      curveSegments: 8,
    }),
    mat(0x57a773, 0.95),
  );
  grass2.rotation.x = Math.PI / 2;
  grass2.position.set(ISLE2.x, 1.3, ISLE2.z);
  grass2.receiveShadow = true;
  scene.add(grass2);

  // Gentle hill at the north side — tall enough to carry a real tunnel
  // for the ring road that passes through it (see buildTunnel).
  const hill = new THREE.Mesh(
    new THREE.SphereGeometry(11, 24, 16),
    mat(0x4f9e68, 0.95),
  );
  hill.scale.set(HILL.rx / 11, HILL.height / 11, HILL.rz / 11);
  hill.position.set(HILL.x, HILL.baseY, HILL.z);
  hill.receiveShadow = true;
  hill.castShadow = true;
  scene.add(hill);

  // Animated foam rings hugging the shoreline.
  for (let i = 0; i < 2; i++) {
    const foamShape = new THREE.Shape(blobPoints(1.2 + i * 1.6));
    const foamGeo = new THREE.ShapeGeometry(foamShape, 8);
    const foam = new THREE.Mesh(
      foamGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.35 - i * 0.12,
        depthWrite: false,
      }),
    );
    foam.rotation.x = Math.PI / 2;
    foam.position.y = -0.28 + i * 0.05;
    foam.renderOrder = 2;
    scene.add(foam);
    animated.foam.push(foam);
  }
  // Same foam rings around the second island's shoreline. The shape is
  // local to ISLE2 and the mesh carries the offset, so the existing
  // pulse animation scales it around the island centre.
  for (let i = 0; i < 2; i++) {
    const foam = new THREE.Mesh(
      new THREE.ShapeGeometry(new THREE.Shape(blobPoints2(1.0 + i * 1.4)), 8),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.35 - i * 0.12,
        depthWrite: false,
      }),
    );
    foam.rotation.x = Math.PI / 2;
    foam.position.set(ISLE2.x, -0.28 + i * 0.05, ISLE2.z);
    foam.renderOrder = 2;
    scene.add(foam);
    animated.foam.push(foam);
  }
}

// ---------------------------------------------------------------------------
// Nature: palms, leafy trees, rocks, shells, starfish, flowers, shrubs
// ---------------------------------------------------------------------------

function palmTree(x: number, z: number, lean = 0.18, s = 1): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = mat(0x8a6844, 0.95);
  let px = 0;
  let py = 0;
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16 - i * 0.02, 0.2 - i * 0.02, 1.1, 8),
      trunkMat,
    );
    px += lean * i * 0.32;
    py += 1.0;
    seg.position.set(px, py, 0);
    seg.rotation.z = -lean;
    seg.castShadow = true;
    g.add(seg);
  }
  const topX = px + lean * 1.1;
  const topY = py + 0.6;
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 2.6, 5),
      mat(0x2f9e5f, 0.9),
    );
    const a = (i / 7) * Math.PI * 2;
    leaf.position.set(topX + Math.cos(a) * 0.9, topY + 0.25, Math.sin(a) * 0.9);
    leaf.rotation.set(Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15);
    leaf.castShadow = true;
    g.add(leaf);
  }
  for (let i = 0; i < 3; i++) {
    const nut = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 8, 8),
      mat(0x6d4c2f, 0.9),
    );
    nut.position.set(topX + (i - 1) * 0.24, topY - 0.15, (i % 2) * 0.2 - 0.1);
    g.add(nut);
  }
  g.position.set(x, 1.45, z);
  g.scale.setScalar(s);
  g.rotation.y = Math.random() * Math.PI * 2;
  return g;
}

function leafyTree(x: number, z: number, s = 1): THREE.Group {
  const g = new THREE.Group();
  const trunk = cyl(0.18, 0.26, 1.8, 0x7a5636, 8);
  trunk.position.y = 0.9;
  g.add(trunk);
  const greens = [0x3f9e57, 0x4cae67, 0x37914e];
  for (let i = 0; i < 3; i++) {
    const blob = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.25 - i * 0.22, 1),
      new THREE.MeshStandardMaterial({
        color: greens[i % 3] ?? 0x3f9e57,
        roughness: 0.95,
        flatShading: true,
      }),
    );
    blob.position.set((i - 1) * 0.65, 2.3 + i * 0.5, (i % 2) * 0.5 - 0.25);
    blob.castShadow = true;
    g.add(blob);
  }
  g.position.set(x, 1.45, z);
  g.scale.setScalar(s);
  return g;
}

function rock(x: number, z: number, s: number, y = 0.9): THREE.Mesh {
  const r = new THREE.Mesh(
    new THREE.IcosahedronGeometry(s, 0),
    new THREE.MeshStandardMaterial({
      color: 0x8d9299,
      roughness: 0.95,
      flatShading: true,
    }),
  );
  r.position.set(x, y, z);
  r.rotation.set(Math.random() * 2, Math.random() * 2, Math.random() * 2);
  r.castShadow = true;
  r.receiveShadow = true;
  return r;
}

function buildNature(scene: THREE.Scene) {
  // Layout rule (owner): every plant sits in a green/beach zone with clear
  // spacing — never on the ring road (r 27.4..32.6), never on a footpath,
  // a building pad, the field, the plaza, or the pier deck.
  const palmSpots: [number, number, number][] = [
    [-46, 8, 1.1], [-42, -20, 0.95], [-29, 37, 1.05], [35, 32, 1],
    [46, 6, 1.15], [38, -27, 0.9], [15, 43, 1.05], [-11, 45, 0.9],
    [44, 17, 0.95], [-47, -5, 1], [24, -40, 0.9], [-32, -35, 1.05],
  ];
  for (const [x, z, s] of palmSpots) scene.add(palmTree(x, z, 0.16 + Math.random() * 0.12, s));

  const treeSpots: [number, number][] = [
    [-38, 25], [13, -19], [24, 2], [8, 24], [19, -17], [-37, -26],
    [36, 29], [2, -14], [-20.5, 8.6],
  ];
  for (const [x, z] of treeSpots) scene.add(leafyTree(x, z, 0.9 + Math.random() * 0.35));

  // Swing hanging from one beach tree. (The tree stood at (-31, -6) —
  // radius 31.6, ON the ring road, with the swing seat hanging over
  // the asphalt. Now on the west beach at (-34, -8).)
  const swingTree = leafyTree(-45, -10.5, 1.25);
  scene.add(swingTree);
  const swing = new THREE.Group();
  const ropeL = cyl(0.02, 0.02, 1.5, 0xd8cfc0, 6);
  ropeL.position.set(-0.4, -0.75, 0);
  const ropeR = ropeL.clone();
  ropeR.position.x = 0.4;
  const seat = rbox(1.1, 0.08, 0.4, 0xa9743f, 0.03);
  seat.position.y = -1.5;
  swing.add(ropeL, ropeR, seat);
  swing.position.set(-43.6, 3.6, -10.5);
  swing.name = "swing";
  scene.add(swing);

  // Rocks around the shore.
  const rockSpots: [number, number, number, number][] = [
    [44, -21, 1.5, 0.6], [46, -16, 0.9, 0.5], [-45, 19, 1.3, 0.6],
    [-47, -12, 1.0, 0.5], [19, 45, 1.1, 0.5], [-17, -46, 1.4, 0.6],
    [35, 35, 0.8, 0.45], [-35, 35, 0.9, 0.5], [49, 7, 1.2, 0.55],
  ];
  for (const [x, z, s, y] of rockSpots) scene.add(rock(x, z, s, y));

  // Shrubs & flowers: FIXED, hand-placed spots in green/beach zones only.
  // (They used to be scattered with Math.random() and landed on the ring
  // road, footpaths, the plaza and building pads — the "berserakan" mess.)
  // PROP AUDIT: five of these stood ON the ring road (radius
  // 27.4..32.6) or touching its edge — (-24,-18) r=30.0, (20,-22)
  // r=29.7, (26,-14) r=29.5, (14,-24) r=27.8, (-14,30) r=33.1 — and
  // (26, 6) cleared the asphalt by only 0.14. All six moved to real
  // green spots; the traffic car drives the ring and clipped them.
  const SHRUB_SPOTS: [number, number][] = [
    [-20, -15], [-16, -20], [17, -19], [21.5, -6], [-43, 14], [-42, -20],
    [10, 23], [27, 37], [-20, 42], [32, -34], [6, -20], [-2, -18],
    [25.3, 5.6], [41, 24], [-40, 27], [12.5, -21.5], [-18, -25], [8, 18],
    [-22, 22], [30, -34],
  ];
  const shrubGeo = new THREE.IcosahedronGeometry(0.42, 1);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x3c9153, roughness: 0.95, flatShading: true });
  const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, SHRUB_SPOTS.length);
  const dummy = new THREE.Object3D();
  SHRUB_SPOTS.forEach(([sx, sz], i) => {
    dummy.position.set(sx, 1.62, sz);
    dummy.scale.setScalar(0.7 + (i % 5) * 0.16);
    dummy.rotation.y = i * 1.7;
    dummy.updateMatrix();
    shrubs.setMatrixAt(i, dummy.matrix);
  });
  shrubs.castShadow = true;
  scene.add(shrubs);

  const FLOWER_SPOTS: [number, number][] = [
    [-10, -16], [16, -14], [-34, -29], [18, 20], [-30, -2], [4, -24],
    [24, 42], [-21, 45], [43, -14], [-46, 10], [0, 24], [-27, -39],
  ];
  const flowerColors = [0xff5d73, 0xffb340, 0xff7ad9, 0xffffff];
  FLOWER_SPOTS.forEach(([fx, fz], i) => {
    const f = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 8, 8),
      mat(flowerColors[i % flowerColors.length] ?? 0xff5d73, 0.7),
    );
    f.position.set(fx, 1.75, fz);
    scene.add(f);
    const stem = cyl(0.03, 0.03, 0.35, 0x3c9153, 6);
    stem.position.set(fx, 1.55, fz);
    scene.add(stem);
  });

  const shellColors = [0xfff3e0, 0xffd9c0, 0xf7c8d8];
  for (let i = 0; i < 16; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = islandRadius(a) - 2.5 - Math.random() * 2;
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 6),
      mat(shellColors[i % 3] ?? 0xfff3e0, 0.6),
    );
    shell.scale.y = 0.45;
    shell.position.set(Math.cos(a) * r, 1.15, Math.sin(a) * r);
    scene.add(shell);
  }
  for (let i = 0; i < 5; i++) {
    const a = 0.6 + i * 1.15;
    const r = islandRadius(a) - 3;
    const star = new THREE.Group();
    for (let k = 0; k < 5; k++) {
      const arm = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.42, 6),
        mat(0xff9d5c, 0.8),
      );
      const aa = (k / 5) * Math.PI * 2;
      arm.position.set(Math.cos(aa) * 0.16, 0, Math.sin(aa) * 0.16);
      arm.rotation.set(Math.sin(aa) * 1.35, 0, -Math.cos(aa) * 1.35);
      star.add(arm);
    }
    star.position.set(Math.cos(a) * r, 1.18, Math.sin(a) * r);
    scene.add(star);
  }
}

// ---------------------------------------------------------------------------
// Maritime: pier, boats, buoy, fish cage, lighthouse, gazebo, beach set
// ---------------------------------------------------------------------------

function buildMaritime(
  scene: THREE.Scene,
  animated: { boats: THREE.Group[]; buoy: THREE.Mesh | null },
) {
  // Wooden pier heading south into the sea, with posts and rope rails.
  const pier = new THREE.Group();
  const dir = new THREE.Vector2(0.16, 0.99).normalize();
  const base = new THREE.Vector2(dir.x * 44, dir.y * 44); // widened island: pier starts outside the new ring (r 44) and reaches the new shoreline
  for (let i = 0; i < 10; i++) {
    const plank = rbox(3.4, 0.18, 1.55, i % 2 ? 0xa9743f : 0x9c6a38, 0.03);
    plank.position.set(base.x + dir.x * i * 1.5, 0.55, base.y + dir.y * i * 1.5);
    plank.rotation.y = -Math.atan2(dir.y, dir.x) + Math.PI / 2;
    pier.add(plank);
    if (i % 2 === 0) {
      for (const side of [-1.5, 1.5]) {
        const post = cyl(0.09, 0.09, 1.7, 0x7a5636, 8);
        post.position.set(
          base.x + dir.x * i * 1.5 - dir.y * side,
          0.1,
          base.y + dir.y * i * 1.5 + dir.x * side,
        );
        pier.add(post);
      }
    }
  }
  // Rope rails along both sides.
  for (const side of [-1.5, 1.5]) {
    const ropePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 9; i++) {
      ropePts.push(
        new THREE.Vector3(
          base.x + dir.x * i * 1.5 - dir.y * side,
          1.05 - (i % 2 === 0 ? 0 : 0.16),
          base.y + dir.y * i * 1.5 + dir.x * side,
        ),
      );
    }
    const rope = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ropePts), 24, 0.035, 6),
      mat(0xd8cfc0, 0.95),
    );
    pier.add(rope);
  }
  const pierSign = signPlane("PULAU BUNGRAHMAN", 3.6, 0.8, "#7a4a21");
  pierSign.position.set(base.x - dir.y * 2.1, 1.9, base.y + dir.x * 2.1);
  pierSign.rotation.y = Math.PI / 2 + 0.16;
  pier.add(pierSign);
  const signPostL = cyl(0.07, 0.07, 2.2, 0x7a5636, 8);
  signPostL.position.set(base.x - dir.y * 2.1, 0.9, base.y + dir.x * 2.1);
  pier.add(signPostL);
  // Pier-end lamp: post in the far corner of the deck (clear of the
  // walking centre line), bulb + ground pool driven by the same shared
  // day-night lamp materials as the street lamps.
  const pierLampX = base.x + dir.x * 13 - dir.y * 1.35;
  const pierLampZ = base.y + dir.y * 13 + dir.x * 1.35;
  const pierPost = cyl(0.06, 0.07, 1.5, 0x7a5636, 8);
  pierPost.position.set(pierLampX, 1.35, pierLampZ);
  pier.add(pierPost);
  const pierBulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), LAMP_BULB_MAT);
  pierBulb.position.set(pierLampX, 2.18, pierLampZ);
  pier.add(pierBulb);
  const pierPool = new THREE.Mesh(new THREE.CircleGeometry(1.3, 20), LAMP_POOL_MAT);
  pierPool.rotation.x = -Math.PI / 2;
  pierPool.position.set(pierLampX, 0.67, pierLampZ);
  pierPool.renderOrder = 2;
  pier.add(pierPool);
  pier.position.y = 1.2;
  scene.add(pier);

  // Wooden boat + motor boat bobbing by the pier.
  function boat(hullColor: number, motor: boolean): THREE.Group {
    const b = new THREE.Group();
    const hull = rbox(1.5, 0.55, 3.4, hullColor, 0.16);
    hull.position.y = 0.1;
    b.add(hull);
    const inner = rbox(1.2, 0.3, 2.9, 0x8a6844, 0.1);
    inner.position.y = 0.42;
    b.add(inner);
    const bench = rbox(1.2, 0.1, 0.5, 0xa9743f, 0.03);
    bench.position.y = 0.5;
    b.add(bench);
    if (motor) {
      const engine = rbox(0.5, 0.7, 0.35, 0x2b3a42, 0.08);
      engine.position.set(0, 0.45, -1.8);
      b.add(engine);
      const canopy = rbox(1.3, 0.08, 1.4, 0xf7f5ef, 0.03);
      canopy.position.set(0, 1.45, 0.5);
      b.add(canopy);
      for (const [cx, cz] of [[-0.55, 1.1], [0.55, 1.1], [-0.55, -0.1], [0.55, -0.1]] as const) {
        const pole = cyl(0.035, 0.035, 0.95, 0x9aa5ad, 6);
        pole.position.set(cx, 0.95, cz);
        b.add(pole);
      }
    }
    return b;
  }
  const boat1 = boat(0xc4552d, false);
  boat1.position.set(14, -0.25, 56);
  boat1.rotation.y = 0.5;
  boat1.scale.setScalar(1.2);
  scene.add(boat1);
  animated.boats.push(boat1);
  const boat2 = boat(0x2e7ea6, true);
  boat2.position.set(0, -0.25, 59);
  boat2.rotation.y = -0.4;
  boat2.scale.setScalar(1.2);
  scene.add(boat2);
  animated.boats.push(boat2);

  // Buoy + small fish cage (keramba) floating near shore.
  const buoy = cyl(0.32, 0.42, 0.7, 0xe23b2e, 10);
  buoy.position.set(31, -0.3, 52);
  scene.add(buoy);
  animated.buoy = buoy;
  const cage = new THREE.Group();
  const cageFrame = rbox(3.4, 0.25, 3.4, 0x7a5636, 0.05);
  cage.add(cageFrame);
  const net = new THREE.Mesh(
    new THREE.BoxGeometry(3, 1.1, 3),
    new THREE.MeshStandardMaterial({
      color: 0x22303a,
      transparent: true,
      opacity: 0.4,
      wireframe: true,
    }),
  );
  net.position.y = -0.6;
  cage.add(net);
  cage.position.set(-21, -0.35, 52);
  scene.add(cage);

  // Small lighthouse on the rocky north-east tip.
  const light = new THREE.Group();
  const baseRock = rock(0, 0, 2.2, 0.4);
  light.add(baseRock);
  const tower = cyl(0.85, 1.15, 3.6, 0xf7f5ef, 16);
  tower.position.y = 2.4;
  light.add(tower);
  const band = cyl(0.97, 1.05, 0.8, 0xe23b2e, 16);
  band.position.y = 2.2;
  light.add(band);
  const lampRoom = cyl(0.62, 0.62, 0.8, 0xffd76a, 12, 0.3);
  lampRoom.position.y = 4.6;
  light.add(lampRoom);
  // The lighthouse glass glows with the night (registered for the
  // day-night cycle; dim by day, bright after dark).
  const lampRoomMat = lampRoom.material as THREE.MeshStandardMaterial;
  lampRoomMat.emissive = new THREE.Color(0xffc94d);
  lampRoomMat.emissiveIntensity = 0.4;
  GLOW_MATS.push({ mat: lampRoomMat, kind: "beacon" });
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.8, 12), mat(0xe23b2e, 0.7));
  roof.position.y = 5.4;
  roof.castShadow = true;
  light.add(roof);
  const beacon = new THREE.PointLight(0xffd76a, 12, 26);
  beacon.name = "lampBeacon";
  beacon.position.y = 4.6;
  light.add(beacon);
  light.position.set(35, 0.7, -32);
  scene.add(light);

  // Gazebo (saung) in the west garden, INSIDE the ring road — it used
  // to sit at (-27, 13), which is radius 30: literally ON the ring
  // road, and the only footpath to it ran along the asphalt. Now it
  // stands on the grass west of the office, reached by its own path
  // from the plaza.
  const gazebo = new THREE.Group();
  for (const [gx, gz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) {
    const post = cyl(0.09, 0.09, 2.3, 0x7a5636, 8);
    post.position.set(gx, 1.15, gz);
    gazebo.add(post);
  }
  const gFloor = rbox(4, 0.16, 4, 0xa9743f, 0.04);
  gFloor.position.y = 0.35;
  gazebo.add(gFloor);
  const gRoof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.3, 4), mat(0xc98a4b, 0.95));
  gRoof.position.y = 3.1;
  gRoof.rotation.y = Math.PI / 4;
  gRoof.castShadow = true;
  gazebo.add(gRoof);
  const gBench = rbox(2.6, 0.12, 0.5, 0x8a6844, 0.03);
  gBench.position.set(0, 0.75, -1.2);
  gazebo.add(gBench);
  gazebo.position.set(-23, 1.45, 4);
  scene.add(gazebo);

  // Beach chairs + umbrella, campfire/BBQ, sea viewpoint bench.
  for (let i = 0; i < 2; i++) {
    const chair = new THREE.Group();
    const seatM = rbox(0.7, 0.1, 1.1, i ? 0x2e7ea6 : 0xff8c42, 0.03);
    seatM.rotation.x = -0.5;
    chair.add(seatM);
    chair.position.set(-40 + i * 1.7, 1.1, 20 + i * 0.4);
    chair.rotation.y = -2.2;
    scene.add(chair);
  }
  const umbrella = new THREE.Group();
  const uPole = cyl(0.05, 0.05, 2.3, 0xd8cfc0, 8);
  uPole.position.y = 1.15;
  umbrella.add(uPole);
  const uTop = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.6, 10), mat(0xff5d73, 0.8));
  uTop.position.y = 2.4;
  uTop.castShadow = true;
  umbrella.add(uTop);
  umbrella.position.set(-38.6, 0.95, 21.6);
  umbrella.rotation.z = 0.12;
  scene.add(umbrella);

  const fire = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    fire.add(rock(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0.28, 0.15));
  }
  const logM = cyl(0.09, 0.09, 1.1, 0x6d4c2f, 7);
  logM.rotation.z = Math.PI / 2;
  logM.position.y = 0.2;
  fire.add(logM);
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.85, 8),
    new THREE.MeshStandardMaterial({
      color: 0xff8c2e,
      emissive: 0xff6a00,
      emissiveIntensity: 1.6,
      roughness: 0.5,
    }),
  );
  flame.position.y = 0.6;
  flame.name = "flame";
  fire.add(flame);
  const bbq = rbox(0.9, 0.5, 0.6, 0x2b3a42, 0.06);
  bbq.position.set(1.6, 0.35, 0.4);
  fire.add(bbq);
  fire.position.set(-37, 1.05, 27);
  fire.name = "campfire";
  scene.add(fire);

  const viewpoint = new THREE.Group();
  const vBench = rbox(2, 0.12, 0.55, 0x8a6844, 0.03);
  vBench.position.y = 0.55;
  viewpoint.add(vBench);
  const vBack = rbox(2, 0.6, 0.1, 0x8a6844, 0.03);
  vBack.position.set(0, 0.95, -0.28);
  viewpoint.add(vBack);
  viewpoint.position.set(46, 1.5, -9.5); // stepped north off the Barelang approach corridor (was 46,-2.5, in the bridge lane)
  viewpoint.rotation.y = Math.PI / 2;
  scene.add(viewpoint);
}

// ---------------------------------------------------------------------------
// Buildings & infrastructure
// ---------------------------------------------------------------------------

function flatRoof(w: number, d: number, color: number, y: number): THREE.Group {
  const g = new THREE.Group();
  const slab = rbox(w + 0.7, 0.28, d + 0.7, color, 0.1);
  slab.position.y = y;
  g.add(slab);
  return g;
}

// ---------------------------------------------------------------------------
// Day-night glow registry: builders register every material that must
// follow the simulated daylight cycle (ceiling panels, tunnel fixtures,
// lighthouse glass). The animate loop updates them all from ONE place
// using daylightAt().lamp, so artificial light fades in/out gradually
// with the darkness instead of switching. Cleared on every scene build
// (same pattern as CUTAWAYS). Shared single-instance materials below
// (street-lamp bulbs, ground light pools, vehicle headlights) keep the
// per-frame update O(1) — no extra dynamic point lights are added.
// ---------------------------------------------------------------------------

type GlowKind = "office" | "mess" | "musholla" | "tunnel" | "beacon" | "sign";
const GLOW_MATS: { mat: THREE.MeshStandardMaterial; kind: GlowKind }[] = [];

const LAMP_BULB_MAT = new THREE.MeshStandardMaterial({
  color: 0xffe9a8,
  emissive: 0xffc94d,
  emissiveIntensity: 0.9,
  roughness: 0.4,
});
const LAMP_POOL_MAT = new THREE.MeshBasicMaterial({
  color: 0xffbe78,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const HEADLIGHT_MAT = new THREE.MeshStandardMaterial({
  color: 0x6b5f3a,
  emissive: 0xffd76a,
  emissiveIntensity: 0.15,
  roughness: 0.35,
});
/** Rear lights of every road vehicle — glow red with the same lamp level. */
const TAILLIGHT_MAT = new THREE.MeshStandardMaterial({
  color: 0x4a0f08,
  emissive: 0xff2213,
  emissiveIntensity: 0.1,
  roughness: 0.35,
});
/** Ship navigation lights + bridge windows — driven by the lamp level. */
const NAV_WHITE_MAT = new THREE.MeshStandardMaterial({
  color: 0x555049,
  emissive: 0xfff6da,
  emissiveIntensity: 0.08,
  roughness: 0.4,
});
const NAV_RED_MAT = new THREE.MeshStandardMaterial({
  color: 0x4a0f08,
  emissive: 0xff2a1a,
  emissiveIntensity: 0.08,
  roughness: 0.4,
});
const NAV_GREEN_MAT = new THREE.MeshStandardMaterial({
  color: 0x0a3a1a,
  emissive: 0x2aff5a,
  emissiveIntensity: 0.08,
  roughness: 0.4,
});
const SHIP_WINDOW_MAT = new THREE.MeshStandardMaterial({
  color: 0x39424a,
  emissive: 0xffca7a,
  emissiveIntensity: 0.05,
  roughness: 0.3,
});
/** Plaza fountain water + jets + night glow — driven by the lamp level. */
const FOUNTAIN_WATER_MAT = new THREE.MeshStandardMaterial({
  color: 0x2fa8c8,
  emissive: 0x1a7fae,
  emissiveIntensity: 0.12,
  roughness: 0.15,
  transparent: true,
  opacity: 0.82,
});
const FOUNTAIN_JET_MAT = new THREE.MeshBasicMaterial({
  color: 0xcdeefb,
  transparent: true,
  opacity: 0.5,
  depthWrite: false,
});
const FOUNTAIN_FOAM_MAT = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
});
const FOUNTAIN_POOL_MAT = new THREE.MeshBasicMaterial({
  color: 0x3fb6d9,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

/** Glowing ceiling light panel for building interiors. */
function lampPanel(w = 1.6, kind: GlowKind = "office"): THREE.Mesh {
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0xfff6da,
    emissive: 0xffedb5,
    emissiveIntensity: 1.5,
    roughness: 0.5,
  });
  GLOW_MATS.push({ mat: panelMat, kind });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, 0.55), panelMat);
  return m;
}

function solarPanel(x: number, y: number, z: number, ry = 0): THREE.Group {
  const g = new THREE.Group();
  const panel = rbox(1.7, 0.08, 1.1, 0x173a5e, 0.02, 0.35);
  panel.rotation.x = -0.42;
  g.add(panel);
  const frame = rbox(0.08, 0.5, 0.08, 0x9aa5ad, 0.02);
  frame.position.set(0, -0.22, 0.2);
  g.add(frame);
  g.position.set(x, y, z);
  g.rotation.y = ry;
  return g;
}

function streetLamp(x: number, z: number, garden = false, yBase = 1.45): THREE.Group {
  const g = new THREE.Group();
  const pole = cyl(0.05, 0.07, garden ? 1.1 : 2.6, 0x2b3a42, 8);
  pole.position.y = (garden ? 1.1 : 2.6) / 2;
  g.add(pole);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(garden ? 0.14 : 0.17, 10, 10),
    LAMP_BULB_MAT,
  );
  bulb.position.y = garden ? 1.2 : 2.7;
  g.add(bulb);
  // Warm pool of light on the ground under the lamp — a flat additive
  // disc whose opacity follows the night (shared material, no real
  // point light, so 14 lamps cost one material update per frame).
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(garden ? 1.05 : 1.8, 20),
    LAMP_POOL_MAT,
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.1;
  pool.renderOrder = 2;
  g.add(pool);
  g.position.set(x, yBase, z);
  g.name = "lamp";
  return g;
}

function bench(x: number, z: number, ry = 0, yBase = 1.45): THREE.Group {
  const g = new THREE.Group();
  const seat = rbox(1.8, 0.1, 0.5, 0x8a6844, 0.03);
  seat.position.y = 0.5;
  g.add(seat);
  const back = rbox(1.8, 0.5, 0.08, 0x8a6844, 0.03);
  back.position.set(0, 0.85, -0.24);
  g.add(back);
  for (const s of [-0.75, 0.75]) {
    const leg = rbox(0.1, 0.5, 0.45, 0x5d4630, 0.02);
    leg.position.set(s, 0.25, 0);
    g.add(leg);
  }
  g.position.set(x, yBase, z);
  g.rotation.y = ry;
  return g;
}

function directionSign(x: number, z: number, lines: string[], ry: number): THREE.Group {
  const g = new THREE.Group();
  const post = cyl(0.06, 0.06, 2.3, 0x5d4630, 8);
  post.position.y = 1.15;
  g.add(post);
  lines.forEach((line, i) => {
    const p = signPlane(line, 1.9, 0.42, i % 2 ? "#0e7c86" : "#7a4a21");
    p.position.y = 2.05 - i * 0.5;
    g.add(p);
  });
  g.position.set(x, 1.45, z);
  g.rotation.y = ry;
  return g;
}

function buildOffice(scene: THREE.Scene) {
  const g = new THREE.Group();
  const W = 18;
  const D = 11;
  const H = 3.1;
  const floor = rbox(W, 0.22, D, 0xd9cfc0, 0.05);
  floor.position.y = 0.11;
  g.add(floor);
  const wallMat = 0xf3ead9;
  const back = rbox(W, H, 0.25, wallMat, 0.05);
  back.position.set(0, H / 2, -D / 2);
  g.add(back);
  for (const s of [-1, 1]) {
    const side = rbox(0.25, H, D, wallMat, 0.05);
    side.position.set(s * (W / 2), H / 2, 0);
    g.add(side);
  }
  // Open front: pillars + header beam only, so the interior reads from outside.
  for (const px of [-W / 2 + 0.4, -3, 3, W / 2 - 0.4]) {
    const pillar = rbox(0.35, H, 0.35, 0xe5d9c3, 0.06);
    pillar.position.set(px, H / 2, D / 2);
    g.add(pillar);
  }
  const beam = rbox(W, 0.5, 0.3, 0xe5d9c3, 0.06);
  beam.position.set(0, H - 0.25, D / 2);
  g.add(beam);
  const officeRoof = flatRoof(W, D, 0x3f6d8e, H + 0.35);
  g.add(officeRoof);
  // Interior lighting: warm point light + glowing ceiling panels so the
  // room stays readable when the roof fades away (cutaway).
  const officeLight = new THREE.PointLight(0xffe6bb, 16, 15, 1.8);
  officeLight.name = "lampOffice";
  officeLight.position.set(0, 2.7, 0.5);
  g.add(officeLight);
  for (const lx of [-4.5, 3.5]) {
    const lamp = lampPanel(2.2);
    lamp.position.set(lx, H + 0.16, 0);
    g.add(lamp);
  }
  // Brand sign on the front beam + wall logo inside.
  const sign = signPlane("BungRahman", 6.4, 1.05, "#17252b", "#f26b1d");
  sign.position.set(0, H - 0.25, D / 2 + 0.18);
  g.add(sign);
  const wallSign = signPlane("BungRahman • Studio Konten", 5.4, 0.8, "#f26b1d");
  wallSign.position.set(-3.4, 2.2, -D / 2 + 0.16);
  g.add(wallSign);

  // Six work desks with monitors, in two rows.
  const deskPositions: [number, number][] = [
    [-6.8, -2.6], [-3.4, -2.6], [0, -2.6],
    [-6.8, 0.6], [-3.4, 0.6], [0, 0.6],
  ];
  for (const [dx, dz] of deskPositions) {
    const desk = rbox(2.4, 0.12, 1.15, 0xa9743f, 0.03);
    desk.position.set(dx, 0.95, dz);
    g.add(desk);
    for (const [lx, lz] of [[-1.05, -0.4], [1.05, -0.4], [-1.05, 0.4], [1.05, 0.4]] as const) {
      const leg = rbox(0.09, 0.85, 0.09, 0x6d4c2f, 0.02);
      leg.position.set(dx + lx, 0.5, dz + lz);
      g.add(leg);
    }
    const mon = rbox(1.05, 0.68, 0.07, 0x22303a, 0.03, 0.4);
    mon.position.set(dx, 1.5, dz - 0.25);
    g.add(mon);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.55),
      new THREE.MeshBasicMaterial({ color: 0x9fd8e8 }),
    );
    screen.position.set(dx, 1.5, dz - 0.21);
    g.add(screen);
    const kb = rbox(0.8, 0.05, 0.3, 0xe8e2d4, 0.02);
    kb.position.set(dx, 1.03, dz + 0.15);
    g.add(kb);
    const chairSeat = rbox(0.62, 0.1, 0.6, 0x2b3a42, 0.04);
    chairSeat.position.set(dx, 0.62, dz + 0.95);
    g.add(chairSeat);
    const chairBack = rbox(0.62, 0.75, 0.1, 0x2b3a42, 0.04);
    chairBack.position.set(dx, 1.05, dz + 1.28);
    g.add(chairBack);
  }

  // Meeting area (east side): long table, chairs, whiteboard.
  const mTable = rbox(1.7, 0.12, 4.6, 0x8a6844, 0.04);
  mTable.position.set(6.6, 0.95, -0.9);
  g.add(mTable);
  for (let i = 0; i < 3; i++) {
    for (const s of [-1, 1]) {
      const ch = rbox(0.55, 0.1, 0.55, 0x44546a, 0.04);
      ch.position.set(6.6 + s * 1.45, 0.62, -2.7 + i * 1.8);
      g.add(ch);
      const chB = rbox(0.1, 0.7, 0.55, 0x44546a, 0.04);
      chB.position.set(6.6 + s * 1.85, 1.0, -2.7 + i * 1.8);
      g.add(chB);
    }
  }
  const board = rbox(0.08, 1.5, 3.2, 0xffffff, 0.02, 0.4);
  board.position.set(W / 2 - 0.25, 1.8, -0.9);
  g.add(board);

  // Reception desk near the entrance.
  const recep = rbox(3, 1.05, 0.9, 0x3f6d8e, 0.05);
  recep.position.set(-5.6, 0.55, 3.6);
  g.add(recep);
  const recepSign = signPlane("RESEPSIONIS", 2.2, 0.45, "#17252b");
  recepSign.position.set(-5.6, 0.62, 4.07);
  g.add(recepSign);

  // Pantry (north-west corner): counter, dispenser, fridge, stools.
  const counter = rbox(3.6, 0.95, 0.8, 0xd9cfc0, 0.04);
  counter.position.set(-6.9, 0.5, -4.6);
  g.add(counter);
  const dispenser = rbox(0.45, 1.15, 0.45, 0x9fd8e8, 0.05, 0.4);
  dispenser.position.set(-8.4, 0.6, -4.6);
  g.add(dispenser);
  const fridge = rbox(0.8, 1.7, 0.75, 0xdfe6ea, 0.05, 0.35);
  fridge.position.set(-5.2, 0.9, -4.7);
  g.add(fridge);
  for (let i = 0; i < 3; i++) {
    const stool = cyl(0.26, 0.26, 0.12, 0xc4552d, 12);
    stool.position.set(-7.9 + i * 1.1, 0.62, -3.7);
    g.add(stool);
    const sLeg = cyl(0.05, 0.05, 0.55, 0x9aa5ad, 6);
    sLeg.position.set(-7.9 + i * 1.1, 0.3, -3.7);
    g.add(sLeg);
  }

  // Sofa, bookshelf, indoor plants, wall clock, task board.
  const sofa = rbox(2.6, 0.55, 0.95, 0x0e7c86, 0.1);
  sofa.position.set(2.8, 0.45, -4.5);
  g.add(sofa);
  const sofaBack = rbox(2.6, 0.8, 0.25, 0x0e7c86, 0.1);
  sofaBack.position.set(2.8, 0.85, -4.95);
  g.add(sofaBack);
  const shelf = rbox(2.2, 2, 0.4, 0x8a6844, 0.04);
  shelf.position.set(4.9, 1.05, -4.95);
  g.add(shelf);
  for (let i = 0; i < 8; i++) {
    const book = rbox(0.16, 0.5 + (i % 3) * 0.12, 0.26, [0xe23b2e, 0x2e7ea6, 0xffb340, 0x2e9e5b][i % 4] ?? 0xe23b2e, 0.02);
    book.position.set(4.15 + i * 0.22, 0.75 + Math.floor(i / 4) * 0.85, -4.95);
    g.add(book);
  }
  for (const [px, pz] of [[-8.3, 3.9], [8.3, 3.9], [8.3, -4.8]] as const) {
    const pot = cyl(0.24, 0.18, 0.4, 0xc4552d, 10);
    pot.position.set(px, 0.35, pz);
    g.add(pot);
    const plant = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38, 1), mat(0x3f9e57, 0.95));
    plant.position.set(px, 0.95, pz);
    plant.castShadow = true;
    g.add(plant);
  }
  const clockFace = cyl(0.42, 0.42, 0.07, 0xffffff, 20, 0.4);
  clockFace.rotation.x = Math.PI / 2;
  clockFace.position.set(2.4, 2.35, -D / 2 + 0.18);
  g.add(clockFace);
  const hourHand = rbox(0.05, 0.26, 0.02, 0x17252b, 0.01);
  hourHand.name = "clockHour";
  hourHand.position.set(2.4, 2.35, -D / 2 + 0.24);
  g.add(hourHand);
  const minHand = rbox(0.04, 0.38, 0.02, 0x17252b, 0.01);
  minHand.name = "clockMinute";
  minHand.position.copy(hourHand.position);
  g.add(minHand);
  const taskBoard = rbox(2.6, 1.5, 0.07, 0x2b3a42, 0.03);
  taskBoard.position.set(-0.6, 1.9, -D / 2 + 0.17);
  g.add(taskBoard);
  const noteColors = [0xffd76a, 0xff8fab, 0x9fe870, 0x8ecae6];
  for (let i = 0; i < 6; i++) {
    const note = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.34),
      new THREE.MeshBasicMaterial({ color: noteColors[i % 4] ?? 0xffd76a }),
    );
    note.position.set(-1.65 + (i % 3) * 0.75, 2.2 - Math.floor(i / 3) * 0.62, -D / 2 + 0.22);
    g.add(note);
  }

  g.position.set(OFFICE_POS.x, 1.5, OFFICE_POS.z);
  g.name = "office";
  scene.add(g);
  registerCutaway(officeRoof, "office", new THREE.Vector3(OFFICE_POS.x, 3.4, OFFICE_POS.z), 10.5);
}

const BED_COLORS = [0xf26b1d, 0x0e7c86, 0x7c5cd6, 0xd64f8e, 0x2e9e5b, 0xc98a12, 0x44546a, 0xe23b2e, 0x2e7ea6, 0x8a6844];

function buildMess(scene: THREE.Scene) {
  const g = new THREE.Group();
  const W = 13;
  const D = 9;
  const H = 2.9;
  const floor = rbox(W, 0.22, D, 0xd9cfc0, 0.05);
  floor.position.y = 0.11;
  g.add(floor);
  const back = rbox(W, H, 0.25, 0xe9dfd2, 0.05);
  back.position.set(0, H / 2, -D / 2);
  g.add(back);
  for (const s of [-1, 1]) {
    const side = rbox(0.25, H, D, 0xe9dfd2, 0.05);
    side.position.set(s * (W / 2), H / 2, 0);
    g.add(side);
  }
  for (const px of [-W / 2 + 0.4, 0, W / 2 - 0.4]) {
    const pillar = rbox(0.35, H, 0.35, 0xdccdb4, 0.06);
    pillar.position.set(px, H / 2, D / 2);
    g.add(pillar);
  }
  const beam = rbox(W, 0.45, 0.3, 0xdccdb4, 0.06);
  beam.position.set(0, H - 0.22, D / 2);
  g.add(beam);
  const messRoof = flatRoof(W, D, 0x8e5aa8, H + 0.32);
  g.add(messRoof);
  const messLight = new THREE.PointLight(0xffe6bb, 11, 12, 1.8);
  messLight.name = "lampMess";
  messLight.position.set(0, 2.5, 0);
  g.add(messLight);
  const messLamp = lampPanel(2, "mess");
  messLamp.position.set(0, H + 0.13, 0);
  g.add(messLamp);
  const sign = signPlane("MESS KARYAWAN", 4.6, 0.8, "#17252b", "#ffd76a");
  sign.position.set(0, H - 0.22, D / 2 + 0.18);
  g.add(sign);
  for (let i = 0; i < 3; i++) scene.add(solarPanel(MESS_POS.x - 3.5 + i * 3.2, 1.5 + H + 0.75, MESS_POS.z - 1, 0.2));
  for (let i = 0; i < 2; i++) scene.add(solarPanel(MESS_POS.x - 2 + i * 3.2, 1.5 + H + 0.75, MESS_POS.z + 1.6, 0.2));

  // Beds along the back wall — one per employee, blanket colour per person.
  for (let i = 0; i < 8; i++) {
    const bx = -5.2 + (i % 4) * 2.9;
    const bz = -3.4 + Math.floor(i / 4) * 2.6;
    const frame = rbox(1.15, 0.3, 2.1, 0x8a6844, 0.05);
    frame.position.set(bx, 0.35, bz);
    g.add(frame);
    const mattress = rbox(1.05, 0.18, 2, 0xffffff, 0.06);
    mattress.position.set(bx, 0.58, bz);
    g.add(mattress);
    const blanket = rbox(1.08, 0.1, 1.25, BED_COLORS[i % BED_COLORS.length] ?? 0xf26b1d, 0.05);
    blanket.position.set(bx, 0.66, bz + 0.32);
    g.add(blanket);
    const pillow = rbox(0.7, 0.14, 0.45, 0xf7f5ef, 0.06);
    pillow.position.set(bx, 0.68, bz - 0.7);
    g.add(pillow);
    const numSign = signPlane(`Bed ${i + 1}`, 0.85, 0.3, "#44546a");
    numSign.position.set(bx, 1.15, bz - 1.12);
    g.add(numSign);
  }
  // Wardrobes + small tables between beds.
  for (let i = 0; i < 3; i++) {
    const ward = rbox(1.1, 1.9, 0.5, 0xa9743f, 0.04);
    ward.position.set(-3.7 + i * 2.9, 1.0, -4.15);
    g.add(ward);
  }
  // Living corner: sofa + TV.
  const sofa = rbox(2.4, 0.55, 0.9, 0xc4552d, 0.1);
  sofa.position.set(-4.4, 0.45, 3.4);
  g.add(sofa);
  const tv = rbox(1.7, 1, 0.08, 0x22303a, 0.03, 0.4);
  tv.position.set(-4.4, 1.35, 4.32);
  g.add(tv);
  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.85), new THREE.MeshBasicMaterial({ color: 0x57a773 }));
  tvScreen.position.set(-4.4, 1.35, 4.27);
  tvScreen.rotation.y = Math.PI;
  g.add(tvScreen);
  // Mess kitchen: stove counter, fridge, dining table + chairs.
  const kCounter = rbox(3, 0.95, 0.8, 0xd9cfc0, 0.04);
  kCounter.position.set(4.6, 0.5, -4.5);
  g.add(kCounter);
  for (let i = 0; i < 2; i++) {
    const burner = cyl(0.19, 0.19, 0.04, 0x2b3a42, 14);
    burner.position.set(4 + i * 0.7, 1.0, -4.5);
    g.add(burner);
  }
  const kFridge = rbox(0.85, 1.75, 0.8, 0xdfe6ea, 0.05, 0.35);
  kFridge.position.set(6.05, 0.92, -4.45);
  g.add(kFridge);
  const dTable = rbox(2.6, 0.1, 1.3, 0xa9743f, 0.03);
  dTable.position.set(4.2, 0.85, 1.6);
  g.add(dTable);
  // Eight dining chairs: three per long side + one at each end, matching
  // the eight unique lunch seats in activitySpot (nobody shares a chair).
  for (let i = 0; i < 8; i++) {
    const ch = rbox(0.5, 0.09, 0.5, 0x44546a, 0.04);
    if (i < 3) ch.position.set(3.2 + i * 1.0, 0.55, 0.75);
    else if (i < 6) ch.position.set(3.2 + (i - 3) * 1.0, 0.55, 2.45);
    else ch.position.set(i === 6 ? 2.5 : 5.9, 0.55, 1.6);
    g.add(ch);
  }
  // Simple bathroom corner (partition, toilet, sink).
  const bathWall = rbox(2.2, 2, 0.15, 0xbcd8de, 0.03);
  bathWall.position.set(5.6, 1, 3.6);
  bathWall.rotation.y = Math.PI / 2;
  g.add(bathWall);
  const toilet = cyl(0.26, 0.3, 0.5, 0xffffff, 12, 0.35);
  toilet.position.set(5.9, 0.3, 2.6);
  g.add(toilet);
  const sink = rbox(0.6, 0.75, 0.45, 0xffffff, 0.04, 0.35);
  sink.position.set(5.9, 0.4, 4);
  g.add(sink);

  g.position.set(MESS_POS.x, 1.5, MESS_POS.z);
  g.name = "mess";
  scene.add(g);
  registerCutaway(messRoof, "mess", new THREE.Vector3(MESS_POS.x, 3.2, MESS_POS.z), 8.5);

  // Water tank on a stand beside the Mess.
  const tank = new THREE.Group();
  for (const [tx, tz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]] as const) {
    const leg = rbox(0.12, 1.8, 0.12, 0x9aa5ad, 0.02);
    leg.position.set(tx, 0.9, tz);
    tank.add(leg);
  }
  const body = cyl(1, 1, 1.7, 0x2e7ea6, 16, 0.4);
  body.position.y = 2.6;
  tank.add(body);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.5, 16), mat(0x1f6f8b, 0.5));
  cap.position.y = 3.7;
  tank.add(cap);
  tank.position.set(22.8, 1.45, -11.6); // (widened ring: its radius 25.5 now sits 9.9 clear of the inner asphalt edge at 35.4)
  scene.add(tank);
}

function buildInfra(scene: THREE.Scene) {
  // Rounded ring road (full torus-flat ring), centre dashes, zebra crossing.
  const road = new THREE.Mesh(
    new THREE.RingGeometry(ROAD_R - 2.6, ROAD_R + 2.6, 96),
    mat(0x3a4148, 0.95),
  );
  road.rotation.x = -Math.PI / 2;
  road.position.y = 1.52;
  road.receiveShadow = true;
  scene.add(road);
  const edge = new THREE.Mesh(
    new THREE.RingGeometry(ROAD_R + 2.6, ROAD_R + 3.1, 96),
    mat(0xd9cfc0, 0.95),
  );
  edge.rotation.x = -Math.PI / 2;
  edge.position.y = 1.51;
  edge.receiveShadow = true;
  scene.add(edge);
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const dash = rbox(1.15, 0.03, 0.22, 0xf7f5ef, 0.01);
    dash.position.set(Math.cos(a) * ROAD_R, 1.55, Math.sin(a) * ROAD_R);
    dash.rotation.y = -a + Math.PI / 2;
    scene.add(dash);
  }
  // Zebra crossings: on the pier-path ray (south) and at the parking entry ray.
  function zebra(angle: number) {
    for (let i = 0; i < 5; i++) {
      const off = (i - 2) * 0.95;
      const stripe = rbox(0.55, 0.03, 4.4, 0xffffff, 0.01);
      const cx = Math.cos(angle) * ROAD_R - Math.sin(angle) * off;
      const cz = Math.sin(angle) * ROAD_R + Math.cos(angle) * off;
      stripe.position.set(cx, 1.56, cz);
      stripe.rotation.y = Math.PI / 2 - angle;
      scene.add(stripe);
    }
  }
  zebra(Math.atan2(32.5, 4.8));
  zebra(Math.atan2(14, 15));
  // MBG delivery bay: a paved lay-by on the INNER shoulder of the ring
  // at the point nearest the Mess, so the meal truck stops clear of
  // the traffic lane (bay centre r34, asphalt band starts at 35.4)
  // instead of locking the ring. RingGeometry theta runs opposite to
  // world angle after the -90° X rotation, hence the sign flip.
  {
    const bay = new THREE.Mesh(
      new THREE.RingGeometry(32.7, 35.7, 28, 1, -MBG_STOP_ANGLE - 0.24, 0.48),
      mat(0x454d55, 0.95),
    );
    bay.rotation.x = -Math.PI / 2;
    bay.position.y = 1.515;
    bay.receiveShadow = true;
    scene.add(bay);
    const bayLine = new THREE.Mesh(
      new THREE.RingGeometry(32.85, 33.05, 28, 1, -MBG_STOP_ANGLE - 0.24, 0.48),
      new THREE.MeshBasicMaterial({ color: 0xf7f5ef, transparent: true, opacity: 0.7 }),
    );
    bayLine.rotation.x = -Math.PI / 2;
    bayLine.position.y = 1.53;
    scene.add(bayLine);
    // Sign + stacked food crates on the grass inside the bay.
    const signA = MBG_STOP_ANGLE;
    const sx = Math.cos(signA) * 31.6;
    const sz = Math.sin(signA) * 31.6;
    const post = cyl(0.06, 0.06, 1.9, 0x5d4630, 8);
    post.position.set(sx, 2.4, sz);
    scene.add(post);
    const sign = signPlane("ANTAR MAKANAN", 2.5, 0.55, "#1d4fa3");
    sign.position.set(sx, 3.35, sz);
    sign.rotation.y = Math.atan2(Math.cos(signA), Math.sin(signA));
    scene.add(sign);
    const crateA = MBG_STOP_ANGLE + 0.14;
    const cx = Math.cos(crateA) * 31.9;
    const cz = Math.sin(crateA) * 31.9;
    const crateCols = [0x2e7ea6, 0xe8e2d4, 0xf2b705];
    crateCols.forEach((c, i) => {
      const crate = rbox(0.85, 0.42, 0.85, c, 0.04, 0.7);
      crate.position.set(cx, 1.72 + i * 0.44, cz);
      crate.rotation.y = i * 0.18;
      scene.add(crate);
    });
  }
  // Rounded plaza in front of the office + circular field.
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(5.6, 40), mat(0xd9c9a8, 0.95));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(-7, 1.53, 9);
  plaza.receiveShadow = true;
  scene.add(plaza);
  const field = new THREE.Mesh(new THREE.CircleGeometry(5.2, 40), mat(0x4cae67, 0.95));
  field.rotation.x = -Math.PI / 2;
  field.position.set(-5, 1.53, 21);
  field.receiveShadow = true;
  scene.add(field);
  const fieldRing = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.55, 40), mat(0xf7f5ef, 0.9));
  fieldRing.rotation.x = -Math.PI / 2;
  fieldRing.position.set(-5, 1.53, 21);
  scene.add(fieldRing);

  // Curved paving footpaths (tube-flattened along arcs) between zones.
  const pathMat = mat(0xd9c9a8, 0.95);
  function path(pts: [number, number][]) {
    const curve = new THREE.CatmullRomCurve3(
      pts.map(([x, z]) => new THREE.Vector3(x, 1.54, z)),
    );
    const geo = new THREE.TubeGeometry(curve, 32, 0.85, 6, false);
    const mesh = new THREE.Mesh(geo, pathMat);
    mesh.scale.y = 0.12;
    mesh.position.y = 1.54 * (1 - 0.12);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  // One connected network, consistent ~1.7 width, door to door: every
  // segment starts/ends at a door, the plaza, a slab edge or the pier,
  // and none of them cuts through a building, a tree or another object.
  // The network meets the ring road at ONE point only — the south zebra
  // crossing — and even there the TAN RIBBON STOPS at both asphalt
  // edges: the inner segment ends on the zebra ray at r 34.3 (tube edge
  // 35.15, asphalt starts 35.4) and the outer segment resumes on the
  // same ray at r 42.2 (edge ring ends 41.1). Only the white zebra
  // stripes cross the asphalt, radially, exactly between the two ribbon
  // ends. (The old pier path was ONE continuous tube from the plaza to
  // the pier base: it painted ~7.5 units of tan ribbon diagonally over
  // the blacktop — the owner's "jalan masih tertimpa" screenshot.)
  // The NPC router (HUB_ROUTES) walks exactly these lines.
  path([[-13.2, 1.6], [-13, 3.4], [-10, 6], [-7, 9]]); // kantor floor edge -> door -> plaza
  path([[-7, 9], [-3.5, 12.5], [0.6, 17.2], [1.6, 22.3], [2.4, 27.5], [4.6, 31.16], [5.01, 33.93]]); // plaza -> zebra INNER edge (on the zebra ray, stops before the asphalt)
  path([[6.17, 41.75], [6.6, 42.7], [7.02, 43.44]]); // zebra OUTER edge -> pier base (resumes on the same ray, clear of the edge ring)
  // Field entrance spur: ONE short connector from the field's white
  // ring to the pier path at (1.6, 22.3), so the field loop reads as
  // part of the network with a single clear junction — not a floating
  // oval stranded on the grass.
  path([[0.3, 20.6], [1.0, 21.6], [1.6, 22.3]]);
  path([[-7, 9], [-1, 5], [5, 1], [10, -1.8], [11, -1.6], [11, -3.55]]); // plaza -> Mess door (x 11 = centre of the front opening; the ribbon now reaches just inside the floor line at z -3.5)
  path([[11, -1.6], [14, 0.8], [16.5, 2.5], [19, 5.5], [19.2, 8.7], [18.2, 10.8]]); // Mess door -> pos junction -> parking slab east edge
  path([[19.2, 8.7], [20.9, 10.35], [21.5, 11.4]]); // pos junction -> security post door
  path([[-4, 10.5], [0, 12], [3.5, 12.8], [5.8, 13.2]]); // plaza -> parkir slab
  path([[-7, 9], [-12, 7.6], [-17, 6.4], [-20.4, 5.6], [-23, 6.3]]); // plaza -> gazebo (west garden, inside the ring road)

  // Parking slab with rounded corners + bay markings.
  const slabShape = new THREE.Shape();
  const pw = 12.5;
  const ph = 8.5;
  const pr = 2.6;
  slabShape.moveTo(-pw / 2 + pr, -ph / 2);
  slabShape.lineTo(pw / 2 - pr, -ph / 2);
  slabShape.quadraticCurveTo(pw / 2, -ph / 2, pw / 2, -ph / 2 + pr);
  slabShape.lineTo(pw / 2, ph / 2 - pr);
  slabShape.quadraticCurveTo(pw / 2, ph / 2, pw / 2 - pr, ph / 2);
  slabShape.lineTo(-pw / 2 + pr, ph / 2);
  slabShape.quadraticCurveTo(-pw / 2, ph / 2, -pw / 2, ph / 2 - pr);
  slabShape.lineTo(-pw / 2, -ph / 2 + pr);
  slabShape.quadraticCurveTo(-pw / 2, -ph / 2, -pw / 2 + pr, -ph / 2);
  const curb = new THREE.Mesh(new THREE.ShapeGeometry(slabShape, 6), mat(0xd9cfc0, 0.95));
  curb.rotation.x = -Math.PI / 2;
  curb.scale.set(1.045, 1.07, 1);
  curb.position.set(PARKING_POS.x, 1.52, PARKING_POS.z);
  curb.receiveShadow = true;
  scene.add(curb);
  const slab = new THREE.Mesh(new THREE.ShapeGeometry(slabShape, 6), mat(0x4a5058, 0.95));
  slab.rotation.x = -Math.PI / 2;
  slab.position.set(PARKING_POS.x, 1.54, PARKING_POS.z);
  slab.receiveShadow = true;
  scene.add(slab);
  for (let i = 0; i < 4; i++) {
    const bay = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 4.6),
      new THREE.MeshBasicMaterial({ color: 0xf7f5ef, transparent: true, opacity: 0.55 }),
    );
    bay.rotation.x = -Math.PI / 2;
    bay.position.set(PARKING_POS.x - 4.4 + i * 2.9, 1.56, PARKING_POS.z - 1.4);
    scene.add(bay);
  }
  const parkSign = signPlane("PARKIR", 2.4, 0.55, "#0e7c86");
  parkSign.position.set(PARKING_POS.x - 5.4, 3.3, PARKING_POS.z + 3.6);
  parkSign.rotation.y = 0.5;
  scene.add(parkSign);
  const parkPost = cyl(0.06, 0.06, 1.8, 0x5d4630, 8);
  parkPost.position.set(PARKING_POS.x - 5.4, 2.3, PARKING_POS.z + 3.6);
  scene.add(parkPost);

  // Security post near parking: open front, guard desk + monitor inside,
  // roof registered for cutaway, plus a barrier gate arm by the road.
  const post = new THREE.Group();
  const pFloor = rbox(2.9, 0.18, 2.9, 0xd9cfc0, 0.05);
  pFloor.position.y = 0.09;
  post.add(pFloor);
  const pBack = rbox(2.9, 2.3, 0.22, 0x44546a, 0.05);
  pBack.position.set(0, 1.15, -1.34);
  post.add(pBack);
  for (const s of [-1, 1]) {
    const pSide = rbox(0.22, 2.3, 2.9, 0x44546a, 0.05);
    pSide.position.set(s * 1.34, 1.15, 0);
    post.add(pSide);
    const pPil = rbox(0.3, 2.3, 0.3, 0x3a4756, 0.05);
    pPil.position.set(s * 1.2, 1.15, 1.34);
    post.add(pPil);
  }
  const pDesk = rbox(1.8, 0.1, 0.62, 0x8a6844, 0.03);
  pDesk.position.set(0, 0.88, 0.55);
  post.add(pDesk);
  for (const s of [-0.8, 0.8]) {
    const pLeg = rbox(0.08, 0.8, 0.5, 0x6d4c2f, 0.02);
    pLeg.position.set(s, 0.45, 0.55);
    post.add(pLeg);
  }
  const pMon = rbox(0.85, 0.52, 0.06, 0x22303a, 0.03, 0.4);
  pMon.position.set(-0.3, 1.22, 0.42);
  pMon.rotation.y = 0.35;
  post.add(pMon);
  const pScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.74, 0.42),
    new THREE.MeshBasicMaterial({ color: 0x9fe870 }),
  );
  pScreen.position.set(-0.28, 1.22, 0.46);
  pScreen.rotation.y = 0.35;
  post.add(pScreen);
  const pChairSeat = rbox(0.52, 0.09, 0.5, 0x2b3a42, 0.04);
  pChairSeat.position.set(0.1, 0.55, 1.0);
  post.add(pChairSeat);
  const pChairBack = rbox(0.52, 0.6, 0.09, 0x2b3a42, 0.04);
  pChairBack.position.set(0.1, 0.95, 1.26);
  post.add(pChairBack);
  const postRoof = flatRoof(2.9, 2.9, 0x2b3a42, 2.5);
  post.add(postRoof);
  const pSign = signPlane("SECURITY", 1.9, 0.42, "#17252b", "#ffd76a");
  pSign.position.set(0, 2.05, 1.52);
  post.add(pSign);
  post.position.set(21.5, 1.5, 8.5);
  post.rotation.y = -0.6;
  scene.add(post);
  registerCutaway(postRoof, "post", new THREE.Vector3(21.5, 3.4, 8.5), 4);
  // Barrier gate (palang portal) across the parking entry lane.
  const gate = new THREE.Group();
  const gBase = rbox(0.45, 1.05, 0.45, 0xe23b2e, 0.05);
  gBase.position.y = 0.55;
  gate.add(gBase);
  const gArm = rbox(3.6, 0.14, 0.14, 0xf7f5ef, 0.03);
  gArm.position.set(1.95, 1.02, 0);
  gate.add(gArm);
  for (let i = 0; i < 3; i++) {
    const stripe = rbox(0.5, 0.15, 0.15, 0xe23b2e, 0.02);
    stripe.position.set(0.9 + i * 1.05, 1.02, 0);
    gate.add(stripe);
  }
  // Base east of the slab's north-east corner: it used to stand at
  // (17.6, 12.6), whose obstacle circle (r 0.7 + car radius 1.55)
  // swallowed the orange car's own bay (16.3, 11.6) — every first
  // step out of the bay still landed inside the circle, so the car
  // could not leave the parking lot at all (found by the Barelang
  // drive simulation).
  gate.position.set(18.4, 1.5, 10.0);
  gate.rotation.y = 2.6;
  scene.add(gate);

  // Musholla on FLAT ground in the south-west (it used to sit inside the
  // north hill's slope). Stone pad foundation, open front, prayer interior.
  const MUSH_POS = { x: -19, z: 15.5 };
  const mushPad = rbox(8.4, 0.34, 7.4, 0xcfc4ae, 0.06);
  mushPad.position.set(MUSH_POS.x, 1.4, MUSH_POS.z);
  scene.add(mushPad);
  const mush = new THREE.Group();
  const MW = 6.4;
  const MD = 5.2;
  const MH = 2.6;
  const mFloor = rbox(MW, 0.16, MD, 0xe8e0cd, 0.04);
  mFloor.position.y = 0.08;
  mush.add(mFloor);
  const mBack = rbox(MW, MH, 0.22, 0xeef3e6, 0.05);
  mBack.position.set(0, MH / 2, -MD / 2);
  mush.add(mBack);
  for (const s of [-1, 1]) {
    const mSide = rbox(0.22, MH, MD, 0xeef3e6, 0.05);
    mSide.position.set(s * (MW / 2), MH / 2, 0);
    mush.add(mSide);
    const mPil = rbox(0.32, MH, 0.32, 0xdfe8d8, 0.05);
    mPil.position.set(s * (MW / 2 - 0.35), MH / 2, MD / 2);
    mush.add(mPil);
  }
  const mBeam = rbox(MW, 0.42, 0.28, 0xdfe8d8, 0.05);
  mBeam.position.set(0, MH - 0.21, MD / 2);
  mush.add(mBeam);
  // Roof group (slab + dome + crescent) — fades as one cutaway unit.
  const mushRoof = new THREE.Group();
  const mSlab = rbox(MW + 0.7, 0.26, MD + 0.7, 0x2e9e5b, 0.09);
  mSlab.position.y = MH + 0.3;
  mushRoof.add(mSlab);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.5, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x2e9e5b, 0.5));
  dome.position.y = MH + 0.42;
  dome.castShadow = true;
  mushRoof.add(dome);
  const crescent = cyl(0.05, 0.05, 0.7, 0xffd76a, 8, 0.3);
  crescent.position.y = MH + 2.15;
  mushRoof.add(crescent);
  mush.add(mushRoof);
  const mushLight = new THREE.PointLight(0xffe6bb, 8, 9.5, 1.8);
  mushLight.name = "lampMusholla";
  mushLight.position.set(0, 2.2, 0);
  mush.add(mushLight);
  const mushLamp = lampPanel(1.4, "musholla");
  mushLamp.position.set(0, MH + 0.12, 0);
  mush.add(mushLamp);
  // Interior: mihrab niche + small mimbar on the qibla (back) wall.
  const mihrab = rbox(1, 1.7, 0.14, 0x1f7a45, 0.05);
  mihrab.position.set(-0.9, 0.95, -MD / 2 + 0.19);
  mush.add(mihrab);
  const mihrabTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 0.14, 14, 1, false, 0, Math.PI),
    mat(0x1f7a45, 0.6),
  );
  mihrabTop.rotation.z = Math.PI / 2;
  mihrabTop.rotation.y = Math.PI / 2;
  mihrabTop.position.set(-0.9, 1.8, -MD / 2 + 0.19);
  mush.add(mihrabTop);
  const mimbarBase = rbox(0.7, 0.5, 0.7, 0x8a6844, 0.04);
  mimbarBase.position.set(0.55, 0.3, -MD / 2 + 0.55);
  mush.add(mimbarBase);
  const mimbarTop = rbox(0.55, 0.85, 0.55, 0xa9743f, 0.04);
  mimbarTop.position.set(0.55, 0.95, -MD / 2 + 0.55);
  mush.add(mimbarTop);
  // Prayer rugs (sajadah) in three shaf rows.
  const rugColors = [0x1f7a45, 0x8e2f32, 0x2456a6, 0x1f7a45];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const rug = rbox(0.66, 0.045, 1.1, rugColors[(row + col) % rugColors.length] ?? 0x1f7a45, 0.02);
      rug.position.set(-1.95 + col * 1.3, 0.19, -1.15 + row * 1.35);
      mush.add(rug);
    }
  }
  const mSign = signPlane("MUSHOLLA", 2.4, 0.5, "#2e9e5b");
  mSign.position.set(0, MH - 0.21, MD / 2 + 0.16);
  mush.add(mSign);
  mush.position.set(MUSH_POS.x, 1.57, MUSH_POS.z);
  scene.add(mush);
  registerCutaway(mushRoof, "musholla", new THREE.Vector3(MUSH_POS.x, 3.6, MUSH_POS.z), 5.5);
  // Wudhu station beside the musholla: platform, basins, taps.
  const wudhu = new THREE.Group();
  const wBase = rbox(2.8, 0.22, 1.2, 0xbcd8de, 0.04);
  wBase.position.y = 0.11;
  wudhu.add(wBase);
  for (let i = 0; i < 3; i++) {
    const basin = rbox(0.62, 0.3, 0.8, 0xffffff, 0.04, 0.35);
    basin.position.set(-0.95 + i * 0.95, 0.36, 0);
    wudhu.add(basin);
    const tapPost = cyl(0.045, 0.045, 0.62, 0x9aa5ad, 8, 0.35);
    tapPost.position.set(-0.95 + i * 0.95, 0.55, -0.42);
    wudhu.add(tapPost);
    const tapArm = rbox(0.09, 0.09, 0.4, 0x9aa5ad, 0.02, 0.35);
    tapArm.position.set(-0.95 + i * 0.95, 0.85, -0.24);
    wudhu.add(tapArm);
  }
  const wuSign = signPlane("WUDHU", 1.3, 0.36, "#0e7c86");
  wuSign.position.set(0, 1.15, -0.5);
  wuSign.rotation.y = Math.PI;
  wudhu.add(wuSign);
  // Wudhu station on the musholla's EAST side, north of the footpath —
  // it used to stand south-east of the building, right where the path
  // to the door has to pass, so the path tube clipped its platform.
  wudhu.position.set(MUSH_POS.x + 6.2, 1.5, MUSH_POS.z - 2.7);
  scene.add(wudhu);
  // THE footpath to the musholla: ONE main line from the plaza junction
  // to the front-door terrace (the open SOUTH front), ending at the
  // stone pad. It does not loop around the building, branch, or touch
  // the ring road — the door terrace at (-19, 19.9) is its terminus.
  path([[-9, 11.5], [-11, 15], [-13.8, 18.4], [-16.6, 19.7], [-19, 19.9]]);

  // Warehouse: open front, shelf racks + crates + barrels inside.
  const wh = new THREE.Group();
  const WW = 4.6;
  const WD = 3.6;
  const WH = 2.4;
  const wFloor = rbox(WW, 0.16, WD, 0xcbbfa8, 0.04);
  wFloor.position.y = 0.08;
  wh.add(wFloor);
  const wBack = rbox(WW, WH, 0.2, 0xb08968, 0.05);
  wBack.position.set(0, WH / 2, -WD / 2);
  wh.add(wBack);
  for (const s of [-1, 1]) {
    const wSide = rbox(0.2, WH, WD, 0xb08968, 0.05);
    wSide.position.set(s * (WW / 2), WH / 2, 0);
    wh.add(wSide);
    const wPil = rbox(0.28, WH, 0.28, 0x9a7648, 0.05);
    wPil.position.set(s * (WW / 2 - 0.3), WH / 2, WD / 2);
    wh.add(wPil);
  }
  const whRoof = flatRoof(WW, WD, 0x7a5636, WH + 0.25);
  wh.add(whRoof);
  // Shelf rack with boxes along the back wall.
  for (let lvl = 0; lvl < 3; lvl++) {
    const shelf = rbox(3.4, 0.08, 0.6, 0x6d4c2f, 0.02);
    shelf.position.set(-0.3, 0.5 + lvl * 0.72, -WD / 2 + 0.45);
    wh.add(shelf);
  }
  for (let i = 0; i < 6; i++) {
    const crate = rbox(0.55, 0.42, 0.45, i % 2 ? 0xd9a441 : 0x9fb6c3, 0.03);
    crate.position.set(-1.7 + (i % 3) * 1.05, 0.76 + Math.floor(i / 3) * 0.72, -WD / 2 + 0.45);
    wh.add(crate);
  }
  for (let i = 0; i < 3; i++) {
    const floorCrate = rbox(0.7, 0.55, 0.7, 0xc98a12, 0.04);
    floorCrate.position.set(1.35, 0.36, -0.9 + i * 0.85);
    wh.add(floorCrate);
  }
  for (let i = 0; i < 2; i++) {
    const barrel = cyl(0.32, 0.32, 0.85, 0x2e7ea6, 12, 0.5);
    barrel.position.set(-1.75 + i * 0.75, 0.51, 0.75);
    wh.add(barrel);
  }
  const wSign = signPlane("GUDANG", 1.9, 0.45, "#17252b");
  wSign.position.set(0, 1.6, WD / 2 + 0.16);
  wh.add(wSign);
  wh.position.set(23.5, 1.5, -3.5);
  wh.rotation.y = -0.35;
  scene.add(wh);
  registerCutaway(whRoof, "warehouse", new THREE.Vector3(23.5, 3.2, -3.5), 5);
  scene.add(solarPanel(21.8, 4.35, -3.5, -0.35));
  scene.add(solarPanel(25.2, 4.35, -3.5, -0.35));

  const util = new THREE.Group();
  const uBody = rbox(3, 2.3, 2.4, 0xdfe6ea, 0.06);
  uBody.position.y = 1.15;
  util.add(uBody);
  const utilRoof = flatRoof(3, 2.4, 0x9aa5ad, 2.45);
  util.add(utilRoof);
  const uSign = signPlane("TOILET", 1.6, 0.4, "#0e7c86");
  uSign.position.set(0, 1.45, 1.23);
  util.add(uSign);
  util.position.set(-21, 1.5, -12); // was (-24, -12): its far corner reached radius 28.7 — ON the ring road
  util.rotation.y = 0.5;
  scene.add(util);
  registerCutaway(utilRoof, "toilet", new THREE.Vector3(-21, 3.2, -12), 3.6);
  // Ground solar array on flat ground BEHIND the musholla — clear of
  // the plaza -> musholla footpath (it used to block that path).
  for (let i = 0; i < 3; i++) scene.add(solarPanel(-17.5 - i * 2.1, 2, 11.4, 0.3));

  // Lamps: street lamps on the ring road, garden lamps on paths/plaza.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    scene.add(streetLamp(Math.cos(a) * (ROAD_R - 3.4), Math.sin(a) * (ROAD_R - 3.4)));
  }
  for (const [x, z] of [[-8.2, 15.8], [5.6, 24.6], [8, 6], [-16, 3.2], [21, 1.5], [16, 20.5]] as const) {
    scene.add(streetLamp(x, z, true));
  }
  // Benches, bins, direction signs, low wooden fences — all placed BESIDE
  // the paths/zones they serve, never on a path, slab, plaza or door front.
  // (The field bench moved east to (7.6, 20.8): its old spot at (3, 24.5)
  // sat exactly on the redrawn plaza -> pier footpath. PROP AUDIT: the
  // bench at (24, 16) stood ON the ring road beside the parking zebra —
  // the owner's "kursi di tengah jalan" screenshot — and now sits on the
  // grass south of the parking slab facing the sea; the plaza bench
  // moved off the plaza disc to the grass between plaza and parking,
  // facing in; the west bench moved off the road edge ring onto the
  // beach grass.)
  scene.add(bench(4.5, 9.5, -1.35));
  scene.add(bench(7.6, 20.8, -0.4));
  scene.add(bench(17.5, 18.5, 0.2));
  scene.add(bench(-40, 21, -1.35));
  for (const [x, z] of [[-13.2, 11.2], [22.9, 6.2], [-14.6, 21.4], [20.8, -1.5]] as const) {
    const bin = cyl(0.28, 0.24, 0.65, 0x2e9e5b, 10);
    bin.position.set(x, 1.8, z);
    scene.add(bin);
  }
  scene.add(directionSign(-5.5, 4.5, ["KANTOR", "MESS →", "DERMAGA ↓"], 0.3));
  scene.add(directionSign(17, 6.5, ["PARKIR", "← KANTOR"], -0.7));
  function fenceRun(x0: number, z0: number, x1: number, z1: number) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(2, Math.floor(len / 1.6));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const postM = rbox(0.12, 0.75, 0.12, 0x8a6844, 0.03);
      postM.position.set(x0 + (x1 - x0) * t, 1.85, z0 + (z1 - z0) * t);
      scene.add(postM);
    }
    const rail = rbox(len, 0.09, 0.09, 0xa9743f, 0.02);
    rail.position.set((x0 + x1) / 2, 2.05, (z0 + z1) / 2);
    rail.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    scene.add(rail);
  }
  // PROP AUDIT: all three fence runs touched the ring road — the NW
  // run's first quarter lay on the asphalt (radius up to 28.2), the
  // east run lay ENTIRELY on the asphalt (radius 29.2..30), and the
  // west run crossed onto it from its second post. All three now run
  // on grass inside the ring, still edging the zones they fenced.
  fenceRun(-11, 24.2, -1.5, 25.2);
  fenceRun(19, -14.5, 22.3, -8.2);
  fenceRun(-25.8, 2.5, -26.2, 6.5);
}

// ---------------------------------------------------------------------------
// Barelang Bridge + second-island landmarks (owner: "2 pulau nyambung
// jembatan Barelang", proportional to the main island; masjid from his
// reference photos, Welcome hill facing the main island). The deck is
// REAL traversable ground: groundY follows bridgeDeckY, walkableGround
// bounds the CEO to the deck corridor over the sea, vehicleCollides
// bounds a driven car/moto to the asphalt, and the pylon legs + cable
// anchors sit outside the railing so nothing solid crosses the lane.
// ---------------------------------------------------------------------------

/** Cylinder stretched between two points (pylon legs, cables, rails). */
function beamBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  r: number,
  color: number,
  seg = 8,
  roughness = 0.6,
  cast = true,
): THREE.Mesh {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat(color, roughness));
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = cast;
  return mesh;
}

function buildBridge(scene: THREE.Scene) {
  const g = new THREE.Group();
  const asphalt = 0x3a4148;
  const concrete = 0x9aa0a6;
  // Junction flare where the approach leaves the ring road's east point.
  const flare = new THREE.Mesh(new THREE.CircleGeometry(4.4, 28), mat(asphalt, 0.95));
  flare.rotation.x = -Math.PI / 2;
  flare.position.set(38, 1.525, 0);
  flare.receiveShadow = true;
  g.add(flare);
  // Approach road on the main island's east grass/beach (x 33..48).
  const approach = rbox(15.5, 0.07, 6.4, asphalt, 0.03, 0.95);
  approach.position.set(40.5, 1.53, 0);
  g.add(approach);
  // Zebra crossing over the approach road, just east of the junction.
  for (let i = 0; i < 5; i++) {
    const stripe = rbox(2.3, 0.03, 0.55, 0xffffff, 0.01);
    stripe.position.set(42.6, 1.58, -2.4 + i * 1.2);
    g.add(stripe);
  }
  // Elevated deck in 2-unit segments following bridgeDeckY: concrete
  // slab, asphalt lane, raised sidewalks, edge lines, centre dashes.
  for (let x = 42; x <= 98; x += 4) {
    const xm = x + 2;
    const y = bridgeDeckY(xm);
    const pitch = Math.atan2(bridgeDeckY(xm + 1) - bridgeDeckY(xm - 1), 2);
    const slab = rbox(4.15, 0.38, BRIDGE.deckHalf * 2, concrete, 0.04, 0.9);
    slab.position.set(xm, y - 0.2, 0);
    slab.rotation.z = pitch;
    g.add(slab);
    const lane = rbox(4.15, 0.07, BRIDGE.asphaltHalf * 2, asphalt, 0.02, 0.95);
    lane.position.set(xm, y + 0.01, 0);
    lane.rotation.z = pitch;
    g.add(lane);
    for (const s of [-1, 1]) {
      const walk = rbox(4.15, 0.16, 1.0, 0xd9cfc0, 0.03, 0.95);
      walk.position.set(xm, y + 0.05, s * 3.3);
      walk.rotation.z = pitch;
      g.add(walk);
      const edgeLine = rbox(4.15, 0.03, 0.16, 0xf7f5ef, 0.01);
      edgeLine.position.set(xm, y + 0.06, s * 2.62);
      edgeLine.rotation.z = pitch;
      g.add(edgeLine);
    }
    if (x % 8 === 2) {
      const dash = rbox(1.5, 0.03, 0.22, 0xf7f5ef, 0.01);
      dash.position.set(xm, y + 0.06, 0);
      dash.rotation.z = pitch;
      g.add(dash);
    }
  }
  // Railings: posts + two rails each side, following the deck profile.
  for (const s of [-1, 1]) {
    let prevTop: THREE.Vector3 | null = null;
    let prevMid: THREE.Vector3 | null = null;
    for (let x = 44; x <= 98; x += 3) {
      const y = bridgeDeckY(x);
      const post = cyl(0.045, 0.045, 0.9, 0x5d6d74, 6, 0.45);
      post.position.set(x, y + 0.55, s * BRIDGE.railZ);
      g.add(post);
      const top = new THREE.Vector3(x, y + 1.0, s * BRIDGE.railZ);
      const mid = new THREE.Vector3(x, y + 0.58, s * BRIDGE.railZ);
      if (prevTop && prevMid) {
        g.add(beamBetween(prevTop, top, 0.05, 0x8d9299, 6, 0.4, false));
        g.add(beamBetween(prevMid, mid, 0.035, 0x8d9299, 6, 0.4, false));
      }
      prevTop = top;
      prevMid = mid;
    }
  }
  // Support piers under the ramps (the sea span hangs from the pylons).
  for (const px of [52, 60, 84, 92]) {
    const topY = bridgeDeckY(px) - 0.35;
    for (const s of [-1, 1]) {
      const col = cyl(0.42, 0.5, topY + 0.6, concrete, 10, 0.9);
      col.position.set(px, (topY - 0.6) / 2, s * 2.6);
      g.add(col);
    }
    const cap = rbox(1.1, 0.4, 6.6, concrete, 0.05, 0.9);
    cap.position.set(px, topY - 0.1, 0);
    g.add(cap);
  }
  // TWO A-frame main pylons over the sea span (x 66 + x 78), like the
  // real Barelang (owner correction 2026-12-14: "2 tiang utama loh,
  // bukan 1"). Each pylon: grey legs standing in the water OUTSIDE the
  // deck (|z| 6.4 at the waterline, ~4.8 at deck level) straddling the
  // road, converging to the apex; cross beams below the deck and above
  // it (7.5 clears a driven car roof); red beacon on each apex.
  const legZ = (y: number) => 6.4 * (1 - (y + 0.6) / (BRIDGE.pylonTopY + 0.6));
  for (const px of BRIDGE.pylonXs) {
    for (const s of [-1, 1]) {
      g.add(
        beamBetween(
          new THREE.Vector3(px, -0.6, s * 6.4),
          new THREE.Vector3(px, BRIDGE.pylonTopY, 0),
          0.52,
          0x8d9299,
          10,
          0.7,
        ),
      );
      const footing = cyl(1.15, 1.35, 1.1, concrete, 12, 0.9);
      footing.position.set(px, -0.15, s * 6.4);
      g.add(footing);
    }
    for (const cy of [2.6, 7.5, 12.5]) {
      g.add(
        beamBetween(
          new THREE.Vector3(px, cy, -legZ(cy)),
          new THREE.Vector3(px, cy, legZ(cy)),
          cy < 4 ? 0.4 : 0.3,
          0x8d9299,
          8,
          0.7,
        ),
      );
    }
    const apex = rbox(1.15, 1.5, 1.15, 0x7d848c, 0.1, 0.7);
    apex.position.set(px, BRIDGE.pylonTopY + 0.35, 0);
    g.add(apex);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), NAV_RED_MAT);
    beacon.position.set(px, BRIDGE.pylonTopY + 1.3, 0);
    g.add(beacon);
  }
  // Fan cables from BOTH pylons: dark stays from each pylon's legs down
  // to anchors OUTSIDE the railing (|z| 3.88), both sides. Outer
  // backstays reach down the ramps; inner stays meet at the shared
  // mid-span anchor x 72, so the two fans read as one Barelang span.
  // Farther anchor = higher attach point on the leg.
  const anchorBlocks = new Set<string>();
  for (const px of BRIDGE.pylonXs) {
    const inward = px < 72 ? 1 : -1;
    const anchorXs = [
      px - inward * 14,
      px - inward * 10,
      px - inward * 6,
      px + inward * 3,
      72,
    ];
    for (const ax of anchorXs) {
      const d = Math.abs(ax - px);
      const topY = 10.5 + d * 0.44;
      for (const s of [-1, 1]) {
        const anchor = new THREE.Vector3(ax, bridgeDeckY(ax) + 0.15, s * 3.88);
        const top = new THREE.Vector3(px, topY, s * legZ(topY));
        g.add(beamBetween(top, anchor, 0.045, 0x2b343a, 5, 0.5, false));
        const key = `${ax}:${s}`;
        if (!anchorBlocks.has(key)) {
          anchorBlocks.add(key);
          const block = rbox(0.42, 0.34, 0.3, 0x666e75, 0.04, 0.8);
          block.position.copy(anchor);
          g.add(block);
        }
      }
    }
  }
  // Deck lamps outside the railing, clear of both pylon planes
  // (obstacles registered to match).
  for (const lx of [56, 72, 88]) {
    for (const s of [-1, 1]) {
      g.add(streetLamp(lx, s * 3.55, false, bridgeDeckY(lx) + 0.12));
    }
  }
  // Gantry sign over the approach: JEMBATAN BARELANG, both faces.
  for (const s of [-1, 1]) {
    const post = cyl(0.14, 0.16, 4.9, 0x5d6d74, 8, 0.5);
    post.position.set(45, 3.9, s * 4.1);
    g.add(post);
  }
  const gantryBeam = rbox(0.28, 0.28, 8.6, 0x5d6d74, 0.04, 0.5);
  gantryBeam.position.set(45, 6.35, 0);
  g.add(gantryBeam);
  const signW = signPlane("JEMBATAN BARELANG", 7.6, 1.05, "#0e7c86");
  signW.position.set(44.82, 5.55, 0);
  signW.rotation.y = -Math.PI / 2;
  g.add(signW);
  const signE = signPlane("JEMBATAN BARELANG", 7.6, 1.05, "#0e7c86");
  signE.position.set(45.18, 5.55, 0);
  signE.rotation.y = Math.PI / 2;
  g.add(signE);
  g.add(directionSign(40.5, -4.9, ["BARELANG →", "MASJID →"], 0.35));
  scene.add(g);
}

/** Colourful per-letter sign texture (masjid name letters, transparent). */
function rainbowTextTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 176;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const colors = ["#e23b2e", "#f26b1d", "#f2b705", "#2e9e5b", "#0e7c86", "#2456a6", "#7c5cd6", "#d64f8e"];
    let size = 118;
    ctx.textBaseline = "middle";
    const setFont = () => {
      ctx.font = `900 ${size}px "Plus Jakarta Sans", sans-serif`;
    };
    setFont();
    while (ctx.measureText(text).width > 2000 && size > 40) {
      size -= 6;
      setFont();
    }
    const total = ctx.measureText(text).width;
    let cx = (2048 - total) / 2;
    let ci = 0;
    for (const ch of text) {
      const w = ctx.measureText(ch).width;
      if (ch !== " ") {
        ctx.fillStyle = colors[ci % colors.length] ?? "#e23b2e";
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 5;
        ctx.strokeText(ch, cx, 92);
        ctx.fillText(ch, cx, 92);
        ci += 1;
      }
      cx += w;
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

/** Arched window plane (dark glass) with a slightly larger white frame. */
function archWindow(w: number, h: number): THREE.Group {
  const grp = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -h / 2);
  shape.lineTo(-w / 2, h / 2 - w / 2);
  shape.absarc(0, h / 2 - w / 2, w / 2, Math.PI, 0, true);
  shape.lineTo(w / 2, -h / 2);
  shape.closePath();
  const frame = new THREE.Mesh(
    new THREE.ShapeGeometry(shape, 12),
    mat(0xffffff, 0.7),
  );
  frame.scale.setScalar(1.14);
  grp.add(frame);
  const glass = new THREE.Mesh(
    new THREE.ShapeGeometry(shape, 12),
    new THREE.MeshStandardMaterial({
      color: 0x1d4e6e,
      roughness: 0.25,
      emissive: 0xffca7a,
      emissiveIntensity: 0.05,
    }),
  );
  glass.position.z = 0.02;
  GLOW_MATS.push({ mat: glass.material as THREE.MeshStandardMaterial, kind: "beacon" });
  grp.add(glass);
  return grp;
}

function buildMasjid(scene: THREE.Scene) {
  const g = new THREE.Group();
  const white = 0xf7f4ec;
  const blue = 0x1d6fb8;
  const podium = rbox(11.6, 0.55, 24.2, 0xcfc4ae, 0.06, 0.95);
  podium.position.y = 1.42;
  g.add(podium);
  const floor = rbox(MASJID.w, 0.18, MASJID.d, 0xe8e0cd, 0.04);
  floor.position.y = 1.66;
  g.add(floor);
  const wallY = 1.72 + MASJID.wallH / 2;
  // West facade with a centre door gap (local z -1.1..1.1).
  for (const s of [-1, 1]) {
    const seg = rbox(0.35, MASJID.wallH, 10.4, white, 0.05, 0.8);
    seg.position.set(-MASJID.w / 2, wallY, s * 6.3);
    g.add(seg);
  }
  const lintel = rbox(0.35, 1.15, 2.2, white, 0.05, 0.8);
  lintel.position.set(-MASJID.w / 2, 1.72 + MASJID.wallH - 0.57, 0);
  g.add(lintel);
  // Open arched doorway (trim only — the CEO can walk in).
  const doorTrim = new THREE.Mesh(
    new THREE.TorusGeometry(1.08, 0.13, 8, 20, Math.PI),
    mat(blue, 0.6),
  );
  doorTrim.position.set(-MASJID.w / 2 - 0.18, 3.85, 0);
  doorTrim.rotation.y = Math.PI / 2;
  g.add(doorTrim);
  for (const s of [-1, 1]) {
    const jamb = rbox(0.24, 2.15, 0.24, blue, 0.04, 0.6);
    jamb.position.set(-MASJID.w / 2 - 0.1, 2.78, s * 1.08);
    g.add(jamb);
  }
  // East + north + south walls.
  const east = rbox(0.35, MASJID.wallH, MASJID.d, white, 0.05, 0.8);
  east.position.set(MASJID.w / 2, wallY, 0);
  g.add(east);
  for (const s of [-1, 1]) {
    const side = rbox(MASJID.w, MASJID.wallH, 0.35, white, 0.05, 0.8);
    side.position.set(0, wallY, s * (MASJID.d / 2));
    g.add(side);
  }
  // Blue trim band + cornice + roof slab (photo: white mass, blue line).
  const trim = rbox(0.48, 0.34, MASJID.d + 0.2, blue, 0.04, 0.6);
  trim.position.set(-MASJID.w / 2, 4.95, 0);
  g.add(trim);
  const cornice = rbox(MASJID.w + 0.9, 0.3, MASJID.d + 0.9, white, 0.06, 0.8);
  cornice.position.y = 5.28;
  g.add(cornice);
  const roof = rbox(MASJID.w + 0.4, 0.24, MASJID.d + 0.4, 0xdfe7ee, 0.05, 0.85);
  roof.position.y = 5.52;
  g.add(roof);
  // Arched windows: facade row (skipping the door) + side walls.
  for (const wz of [-9.3, -6.6, -3.9, 3.9, 6.6, 9.3]) {
    const win = archWindow(1.15, 2.3);
    win.position.set(-MASJID.w / 2 - 0.2, 3.25, wz);
    win.rotation.y = -Math.PI / 2;
    g.add(win);
  }
  for (const s of [-1, 1]) {
    for (const wx of [-3.2, 0, 3.2]) {
      const win = archWindow(1.0, 2.0);
      win.position.set(wx, 3.25, s * (MASJID.d / 2 + 0.2));
      win.rotation.y = s > 0 ? 0 : Math.PI;
      g.add(win);
    }
  }
  // Main dome on a windowed drum + finial.
  const drum = cyl(4.35, 4.45, 0.95, white, 24, 0.75);
  drum.position.y = 6.05;
  g.add(drum);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const dw = rbox(0.5, 0.55, 0.1, 0x1d4e6e, 0.03, 0.35);
    dw.position.set(Math.cos(a) * 4.42, 6.05, Math.sin(a) * 4.42);
    dw.rotation.y = -a + Math.PI / 2;
    g.add(dw);
  }
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(4.3, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    mat(0xf2f5f7, 0.4),
  );
  dome.scale.y = 0.84;
  dome.position.y = 6.5;
  dome.castShadow = true;
  g.add(dome);
  const finial = cyl(0.05, 0.09, 1.15, blue, 8, 0.4);
  finial.position.y = 10.55;
  g.add(finial);
  const finialBall = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), mat(0xffd76a, 0.35));
  finialBall.position.y = 11.2;
  g.add(finialBall);
  // Small domes: facade row + two rear corners, each on a blue-ringed drum.
  const smallDome = (x: number, z: number, r: number) => {
    const d = cyl(r, r * 1.04, 0.5, white, 16, 0.75);
    d.position.set(x, 5.85, z);
    g.add(d);
    const ring = cyl(r * 1.06, r * 1.06, 0.16, blue, 16, 0.6);
    ring.position.set(x, 5.66, z);
    g.add(ring);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(r, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(0xf2f5f7, 0.4),
    );
    cap.scale.y = 0.85;
    cap.position.set(x, 6.08, z);
    cap.castShadow = true;
    g.add(cap);
    const spike = cyl(0.03, 0.05, 0.65, blue, 6, 0.4);
    spike.position.set(x, 6.08 + r * 0.85 + 0.28, z);
    g.add(spike);
  };
  for (const dz of [-8.6, -5.2, -1.9, 1.9, 5.2, 8.6]) smallDome(-4.1, dz, 1.28);
  smallDome(3.9, -8.6, 1.6);
  smallDome(3.9, 8.6, 1.6);
  // Flat-roof annex wing east (aerial photo: skylit slab beside the hall).
  const annex = rbox(6.2, 2.7, 15, white, 0.06, 0.8);
  annex.position.set(MASJID.w / 2 + 3.25, 1.72 + 1.35, 0);
  g.add(annex);
  const annexRoof = rbox(6.7, 0.26, 15.5, 0xb9c4cc, 0.05, 0.9);
  annexRoof.position.set(MASJID.w / 2 + 3.25, 4.55, 0);
  g.add(annexRoof);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) {
      const sky = rbox(1.7, 0.1, 2.6, 0x9fd4e8, 0.03, 0.3);
      sky.position.set(MASJID.w / 2 + 1.9 + j * 2.7, 4.72, -4.6 + i * 4.6);
      g.add(sky);
    }
  }
  for (const wz of [-5.5, -2.8, 0, 2.8, 5.5]) {
    const win = archWindow(1.0, 1.9);
    win.position.set(MASJID.w / 2 + 6.4, 3.1, wz);
    win.rotation.y = Math.PI / 2;
    g.add(win);
  }
  // Minaret at the north-west corner: white tapered shaft, blue rings,
  // balcony, blue cone spire (reference photos).
  const minaret = new THREE.Group();
  const mBase = rbox(3.1, 3.5, 3.1, white, 0.08, 0.8);
  mBase.position.y = 1.72 + 1.75;
  minaret.add(mBase);
  const shaft = cyl(0.82, 1.08, 5.6, white, 14, 0.75);
  shaft.position.y = 5.2 + 2.8;
  minaret.add(shaft);
  const ring1 = cyl(1.02, 1.02, 0.42, blue, 14, 0.6);
  ring1.position.y = 7.4;
  minaret.add(ring1);
  const balcony = cyl(1.38, 1.1, 0.42, white, 14, 0.75);
  balcony.position.y = 10.95;
  minaret.add(balcony);
  const balconyBand = cyl(1.4, 1.4, 0.34, 0x22303a, 14, 0.5);
  balconyBand.position.y = 11.3;
  minaret.add(balconyBand);
  const upper = cyl(0.62, 0.78, 2.1, white, 12, 0.75);
  upper.position.y = 12.5;
  minaret.add(upper);
  const ring2 = cyl(0.8, 0.8, 0.34, blue, 12, 0.6);
  ring2.position.y = 13.65;
  minaret.add(ring2);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.78, 2.9, 12), mat(blue, 0.5));
  spire.position.y = 15.25;
  spire.castShadow = true;
  minaret.add(spire);
  const mBall = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), mat(0xffd76a, 0.35));
  mBall.position.y = 16.85;
  minaret.add(mBall);
  for (const s of [-1, 1]) {
    const win = archWindow(0.8, 1.5);
    win.position.set(s * 1.57, 3.6, 0);
    win.rotation.y = s * (Math.PI / 2);
    minaret.add(win);
  }
  minaret.position.set(-3.5, 0, -9.5);
  g.add(minaret);
  // Interior: pillars, mihrab on the east (qibla) wall, mimbar, rugs.
  for (const px2 of [-2.6, 2.6]) {
    for (const pz2 of [-8, -4, 0, 4, 8]) {
      const pillar = cyl(0.22, 0.26, MASJID.wallH, 0xeef3e6, 10, 0.8);
      pillar.position.set(px2, wallY, pz2);
      g.add(pillar);
    }
  }
  const mihrab = archWindow(1.7, 2.6);
  mihrab.position.set(MASJID.w / 2 - 0.22, 3.2, 0);
  mihrab.rotation.y = -Math.PI / 2;
  g.add(mihrab);
  const mimbar = rbox(0.9, 1.5, 0.9, 0x8a6844, 0.05);
  mimbar.position.set(MASJID.w / 2 - 1.1, 2.45, 2.2);
  g.add(mimbar);
  const rugCols = [0x1f7a45, 0x2456a6, 0x8e2f32, 0x1f7a45];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) {
      const rug = rbox(1.15, 0.045, 1.9, rugCols[(row + col) % rugCols.length] ?? 0x1f7a45, 0.02);
      rug.position.set(-3.4 + row * 1.7, 1.78, -7.5 + col * 3);
      g.add(rug);
    }
  }
  g.position.set(MASJID.x, 0, MASJID.z);
  scene.add(g);

  // Plaza west of the facade + steps + colourful name letters on the
  // fence facing the bridge/sea (reference photo 1).
  const plaza = rbox(8.9, 0.34, 21.4, 0xd9c9a8, 0.06, 0.95);
  plaza.position.set(104.3, 1.49, -9.5);
  scene.add(plaza);
  for (let i = 0; i < 3; i++) {
    const step = rbox(0.42, 0.14 + i * 0.13, 9, 0xcfc4ae, 0.03, 0.95);
    step.position.set(99.15 + i * 0.42, 1.52 + i * 0.065, -9.5);
    scene.add(step);
  }
  const fence = rbox(0.4, 0.75, 17.4, 0x8d9299, 0.05, 0.9);
  fence.position.set(99.6, 1.95, -11.5);
  scene.add(fence);
  const hedge = rbox(0.7, 0.65, 17.4, 0x3c9153, 0.12, 0.95);
  hedge.position.set(100.15, 1.95, -11.5);
  scene.add(hedge);
  const signTex = rainbowTextTexture("MASJID SULTAN MAHMUD RIAYAT SYAH");
  for (const s of [-1, 1]) {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(17, 1.46),
      new THREE.MeshBasicMaterial({ map: signTex, transparent: true, alphaTest: 0.08 }),
    );
    sign.position.set(99.6 + s * 0.09, 3.15, -11.5);
    sign.rotation.y = s < 0 ? -Math.PI / 2 : Math.PI / 2;
    scene.add(sign);
  }
  for (const pz3 of [-19.6, -11.5, -3.4]) {
    const post = cyl(0.07, 0.07, 1.7, 0x5d6d74, 8, 0.5);
    post.position.set(99.6, 2.5, pz3);
    scene.add(post);
  }
}

function buildWelcomeHill(scene: THREE.Scene) {
  const hill = new THREE.Mesh(new THREE.SphereGeometry(11, 26, 16), mat(0x4f9e68, 0.95));
  hill.scale.set(WELCOME_HILL.rx / 11, WELCOME_HILL.height / 11, WELCOME_HILL.rz / 11);
  hill.position.set(WELCOME_HILL.x, WELCOME_HILL.baseY, WELCOME_HILL.z);
  hill.receiveShadow = true;
  hill.castShadow = true;
  scene.add(hill);
  // White hillside letters, each seated on the slope facing west-
  // south-west toward the main island + dermaga; they glow at night
  // like the real sign (beacon glow channel).
  const facing = { x: -0.98, z: 0.2 };
  const right = { x: 0.2, z: 0.98 };
  const ry = Math.atan2(facing.x, facing.z);
  const rows: [string, number][] = [
    ["WELCOME", 1.6],
    ["TO BATAM", -1.6],
  ];
  for (const [text, rowOff] of rows) {
    const n = text.length;
    for (let i = 0; i < n; i++) {
      const ch = text[i] ?? "";
      if (ch === " ") continue;
      const off = (i - (n - 1) / 2) * 2.25;
      const lx = 106 + right.x * off - facing.x * rowOff;
      const lz = WELCOME_HILL.z + right.z * off - facing.z * rowOff;
      const canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 144;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.font = `900 108px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(ch, 64, 76);
      }
      const letterMat = new THREE.MeshStandardMaterial({
        map: new THREE.CanvasTexture(canvas),
        transparent: true,
        alphaTest: 0.42,
        roughness: 0.6,
        emissive: 0xffffff,
        emissiveIntensity: 0.12,
      });
      GLOW_MATS.push({ mat: letterMat, kind: "sign" });
      const letter = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.5), letterMat);
      letter.rotation.order = "YXZ";
      letter.rotation.y = ry;
      letter.rotation.x = -0.38;
      letter.position.set(lx, welcomeHillY(lx, lz) + 1.28, lz);
      scene.add(letter);
      const post = cyl(0.045, 0.045, 1.15, 0x5d6d74, 6, 0.6);
      post.position.set(lx - facing.x * 0.3, welcomeHillY(lx, lz) + 0.45, lz - facing.z * 0.3);
      scene.add(post);
    }
  }
}

function buildBatam(scene: THREE.Scene) {
  buildBridge(scene);
  buildMasjid(scene);
  buildWelcomeHill(scene);
  // Second-island road: bridge landing -> roundabout in front of plaza.
  const road2 = rbox(9.5, 0.07, 6.4, 0x3a4148, 0.03, 0.95);
  road2.position.set(100.2, 1.53, 0);
  scene.add(road2);
  const roundabout = new THREE.Mesh(new THREE.CircleGeometry(4.6, 30), mat(0x3a4148, 0.95));
  roundabout.rotation.x = -Math.PI / 2;
  roundabout.position.set(104, 1.54, 0);
  roundabout.receiveShadow = true;
  scene.add(roundabout);
  const centre = new THREE.Mesh(new THREE.CircleGeometry(1.65, 22), mat(0x57a773, 0.95));
  centre.rotation.x = -Math.PI / 2;
  centre.position.set(104, 1.6, 0);
  scene.add(centre);
  scene.add(palmTree(104, 0, 0.12, 0.85));
  scene.add(streetLamp(100.4, 4.6));
  scene.add(directionSign(101.5, 4.2, ["MASJID ↑", "WELCOME ↓"], 0.5));
  // Palms/trees/rocks at the registered obstacle spots + plaza dressing.
  scene.add(palmTree(92, 13, 0.2, 1.05));
  scene.add(palmTree(94, -16, 0.16, 0.95));
  scene.add(palmTree(126, 7, 0.18, 1));
  scene.add(palmTree(128, -15, 0.14, 0.9));
  scene.add(palmTree(101.5, -18.5, 0.15, 0.8));
  scene.add(palmTree(100.8, -4.5, 0.15, 0.8));
  scene.add(leafyTree(127, 12, 1));
  scene.add(leafyTree(95, 19, 0.95));
  scene.add(rock(87, 7, 1.1, 0.55));
  scene.add(rock(131, 3, 1.3, 0.6));
  scene.add(rock(104, -23.5, 1.0, 0.5));
  scene.add(bench(90.5, 6.5, -1.2));
  scene.add(bench(103, -15.5, -Math.PI / 2, 1.66));
  scene.add(bench(103, -6.5, -Math.PI / 2, 1.66));
  scene.add(streetLamp(102, -17, true, 1.66));
  scene.add(streetLamp(102, -3, true, 1.66));
  scene.add(streetLamp(93, 9, true));
}

// ---------------------------------------------------------------------------
// Plaza fountain ("pancuran") — tiered stone centrepiece at the exact
// centre of the bundaran, where every footpath branch meets. Basin
// r 2.2 on the plaza disc r 5.6 leaves the walking ring clear; routed
// walkers arc around it (aroundFountain), free movement stops at the
// rim (OBSTACLES). Water: translucent basin + upper-bowl surfaces with
// expanding ripple rings, 14 arcing jet streams (translucent tubes so
// the streams read in a still frame + a lightweight particle system
// flowing along the same bezier arcs), foam discs where jets land,
// and a blue emissive/pool glow that comes up with the night lamp
// level — no extra dynamic light.
// ---------------------------------------------------------------------------

type FountainRefs = {
  ripples: THREE.Mesh[];
  foam: THREE.Mesh[];
  points: THREE.Points;
  streams: { start: THREE.Vector3; ctrl: THREE.Vector3; end: THREE.Vector3 }[];
  phases: Float32Array;
  streamOf: Uint16Array;
  jitter: Float32Array;
};

function buildFountain(scene: THREE.Scene, refs: { fountain: FountainRefs | null }) {
  const g = new THREE.Group();
  g.name = "pancuran";
  const stone = 0xd8cdb4;
  const stoneDark = 0xb3a284;
  // Night glow pool on the paving around the plinth (lamp-driven).
  const pool = new THREE.Mesh(new THREE.CircleGeometry(3.05, 40), FOUNTAIN_POOL_MAT);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.02;
  pool.renderOrder = 2;
  g.add(pool);
  // Plinth + basin wall + rim.
  const plinth = cyl(2.42, 2.55, 0.16, stoneDark, 36, 0.95);
  plinth.position.y = 0.08;
  g.add(plinth);
  const wall = cyl(FOUNTAIN.basinR, FOUNTAIN.basinR + 0.1, 0.58, stone, 36, 0.9);
  wall.position.y = 0.43;
  g.add(wall);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(FOUNTAIN.basinR, 0.15, 10, 40), mat(stoneDark, 0.9));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.72;
  rim.castShadow = true;
  rim.receiveShadow = true;
  g.add(rim);
  // Basin floor (deep blue, seen through the translucent water) + water.
  const floorDisc = new THREE.Mesh(
    new THREE.CircleGeometry(2.04, 36),
    mat(0x14607e, 0.6),
  );
  floorDisc.rotation.x = -Math.PI / 2;
  floorDisc.position.y = 0.58;
  g.add(floorDisc);
  const water = new THREE.Mesh(new THREE.CircleGeometry(2.04, 36), FOUNTAIN_WATER_MAT);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.75;
  water.renderOrder = 3;
  g.add(water);
  // Central pedestal + collar + capital.
  const pedestal = cyl(0.3, 0.5, 0.82, stone, 20, 0.9);
  pedestal.position.y = 1.05;
  g.add(pedestal);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.1, 8, 24), mat(stoneDark, 0.9));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.82;
  collar.castShadow = true;
  g.add(collar);
  const capital = cyl(0.52, 0.34, 0.2, stoneDark, 20, 0.9);
  capital.position.y = 1.55;
  g.add(capital);
  // Upper bowl + its water.
  const bowl = cyl(1.08, 0.5, 0.32, stone, 28, 0.9);
  bowl.position.y = 1.8;
  g.add(bowl);
  const bowlRim = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.11, 8, 32), mat(stoneDark, 0.9));
  bowlRim.rotation.x = Math.PI / 2;
  bowlRim.position.y = 1.96;
  bowlRim.castShadow = true;
  g.add(bowlRim);
  const bowlWater = new THREE.Mesh(new THREE.CircleGeometry(0.98, 28), FOUNTAIN_WATER_MAT);
  bowlWater.rotation.x = -Math.PI / 2;
  bowlWater.position.y = 1.99;
  bowlWater.renderOrder = 3;
  g.add(bowlWater);
  // Finial column + brand-orange ball the top jets spring from.
  const column = cyl(0.13, 0.2, 0.44, stone, 14, 0.9);
  column.position.y = 2.16;
  g.add(column);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12), mat(0xf26b1d, 0.5));
  ball.position.y = 2.52;
  ball.castShadow = true;
  g.add(ball);
  // Central vertical plume above the ball.
  const plume = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 0.75, 8), FOUNTAIN_JET_MAT);
  plume.position.y = 2.95;
  plume.renderOrder = 4;
  g.add(plume);

  // Jet streams: 8 from the upper-bowl rim down into the basin,
  // 6 from the finial arcing into the upper bowl.
  const streams: FountainRefs["streams"] = [];
  const foam: THREE.Mesh[] = [];
  const addStream = (
    angle: number,
    r0: number,
    y0: number,
    r1: number,
    y1: number,
    r2: number,
    y2: number,
  ) => {
    const dir = new THREE.Vector2(Math.cos(angle), Math.sin(angle));
    const start = new THREE.Vector3(dir.x * r0, y0, dir.y * r0);
    const ctrl = new THREE.Vector3(dir.x * r1, y1, dir.y * r1);
    const end = new THREE.Vector3(dir.x * r2, y2, dir.y * r2);
    streams.push({ start, ctrl, end });
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(start, ctrl, end), 14, 0.032, 5),
      FOUNTAIN_JET_MAT,
    );
    tube.renderOrder = 4;
    g.add(tube);
    const splash = new THREE.Mesh(new THREE.CircleGeometry(0.18, 14), FOUNTAIN_FOAM_MAT);
    splash.rotation.x = -Math.PI / 2;
    splash.position.set(end.x, end.y + 0.015, end.z);
    splash.renderOrder = 4;
    g.add(splash);
    foam.push(splash);
  };
  for (let i = 0; i < 8; i++) {
    addStream((i / 8) * Math.PI * 2 + Math.PI / 8, 1.02, 1.98, 1.58, 2.1, 1.8, 0.76);
  }
  for (let i = 0; i < 6; i++) {
    addStream((i / 6) * Math.PI * 2, 0.14, 2.5, 0.58, 3.02, 0.84, 2.0);
  }
  // Foam ring where the falling water churns around the pedestal.
  const churn = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.78, 28), FOUNTAIN_FOAM_MAT);
  churn.rotation.x = -Math.PI / 2;
  churn.position.y = 0.765;
  churn.renderOrder = 4;
  g.add(churn);
  foam.push(churn);
  // Expanding ripple rings on the basin water (animated in the loop).
  const ripples: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const ripple = new THREE.Mesh(
      new THREE.RingGeometry(0.94, 1.0, 40),
      new THREE.MeshBasicMaterial({
        color: 0xe8f7fd,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    );
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.y = 0.77;
    ripple.renderOrder = 4;
    g.add(ripple);
    ripples.push(ripple);
  }
  // Particles flowing along the same arcs (deterministic seeds).
  const N = 260;
  const positions = new Float32Array(N * 3);
  const phases = new Float32Array(N);
  const streamOf = new Uint16Array(N);
  const jitter = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    streamOf[i] = i % streams.length;
    phases[i] = ((i * 37.7) % 100) / 100;
    jitter[i] = (((i * 53.3) % 100) / 100 - 0.5) * 0.05;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({
      color: 0xd8f2fb,
      size: 0.09,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  points.renderOrder = 5;
  points.frustumCulled = false;
  g.add(points);

  g.position.set(FOUNTAIN.x, 1.53, FOUNTAIN.z);
  scene.add(g);
  refs.fountain = { ripples, foam, points, streams, phases, streamOf, jitter };
}

// ---------------------------------------------------------------------------
// Vehicles
// ---------------------------------------------------------------------------

export function makeCar(color: number, s = 1, openTop = false): THREE.Group {
  const car = new THREE.Group();
  const body = rbox(1.75, 0.5, 3.4, color, 0.14, 0.45);
  body.position.y = 0.5;
  car.add(body);
  if (openTop) {
    // The owner's drivable car is an open-top: with a closed dark cabin
    // the CEO was INVISIBLE while driving (owner's complaint). Open
    // seats + a low windshield keep the driver fully visible from the
    // chase camera, seated at the wheel.
    const shield = rbox(1.5, 0.42, 0.06, 0x9fd4e8, 0.03, 0.25);
    shield.position.set(0, 0.98, 0.62);
    shield.rotation.x = -0.28;
    car.add(shield);
    for (const sx of [-0.42, 0.42]) {
      const seat = rbox(0.52, 0.12, 0.55, 0x2b3a42, 0.04);
      seat.position.set(sx, 0.68, -0.3);
      car.add(seat);
      const back = rbox(0.52, 0.55, 0.11, 0x2b3a42, 0.04);
      back.position.set(sx, 0.95, -0.58);
      car.add(back);
    }
    const wheelT = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 8, 18), mat(0x22303a, 0.4));
    wheelT.position.set(-0.42, 0.92, 0.32);
    wheelT.rotation.x = -0.5;
    car.add(wheelT);
  } else {
    const cabin = rbox(1.55, 0.5, 1.8, 0x22303a, 0.16, 0.3);
    cabin.position.set(0, 0.95, -0.15);
    car.add(cabin);
  }
  // Wheels: cylinder axis across the car (X) — the ring plane is YZ,
  // parallel to travel, touching the ground at y 0. Each wheel sits in
  // a spin group (rolling) and the front pair in steering pivots.
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14);
  const wheelMat = mat(0x1c242a, 0.6);
  const hubGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.26, 10);
  const hubMat = mat(0x9aa5ad, 0.35);
  const spin: THREE.Group[] = [];
  const steer: THREE.Group[] = [];
  for (const [wx, wz] of [[-0.85, 1.1], [0.85, 1.1], [-0.85, -1.1], [0.85, -1.1]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.33, wz);
    const spinG = new THREE.Group();
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.castShadow = true;
    spinG.add(wheel);
    const hub = new THREE.Mesh(hubGeo, hubMat);
    hub.rotation.z = Math.PI / 2;
    spinG.add(hub);
    pivot.add(spinG);
    car.add(pivot);
    spin.push(spinG);
    if (wz > 0) steer.push(pivot);
  }
  car.userData.wheels = { spin, steer, radius: 0.33 };
  const lightGeo = new THREE.BoxGeometry(0.3, 0.12, 0.05);
  for (const s2 of [-0.55, 0.55]) {
    const hl = new THREE.Mesh(lightGeo, HEADLIGHT_MAT);
    hl.position.set(s2, 0.55, 1.72);
    car.add(hl);
    const tl = new THREE.Mesh(lightGeo, TAILLIGHT_MAT);
    tl.position.set(s2, 0.55, -1.72);
    car.add(tl);
  }
  car.scale.setScalar(s);
  return car;
}

// ---------------------------------------------------------------------------
// Ambient ring-road fleet + ships. Everything here follows the same
// orientation convention as makeCar / the old single traffic car: forward
// is +Z, the vehicle sits at (cos a * R, y, sin a * R) with
// rotation.y = -a while its angle increases. Wheels are cylinders whose
// axle runs across the vehicle (X), so the ring plane is parallel to the
// direction of travel and the bottom touches the road; each wheel lives
// in a spin group, the front pair in a steering pivot.
// ---------------------------------------------------------------------------

export type AmbientVehicle = {
  group: THREE.Group;
  kind: "mobil" | "motor" | "truk" | "mbg";
  angle: number;
  speed: number; // current angular speed, rad/s
  cruise: number; // own cruising angular speed, rad/s
  len: number; // bumper-to-bumper length, world units
  radius: number; // collision radius vs the owner's driven vehicle
  // Current lane radius: ROAD_R for the whole fleet, except the MBG
  // delivery truck, which pulls in to MBG_BAY_R for its lunch stop.
  laneR: number;
  // MBG delivery state machine (only set on the MBG truck):
  // keliling = circulating, menepi = pulling into the delivery bay,
  // antar = stopped delivering, gabung = merging back into traffic.
  mbgPhase?: "keliling" | "menepi" | "antar" | "gabung";
  mbgDwell?: number; // real seconds spent stopped in the bay
  mbgDeliveredDay?: number; // sim-day index of the last completed delivery
};

/**
 * MBG delivery stop (owner request "tambahin mobil MBG"): the white
 * Badan Gizi Nasional box truck circulates with the ambient fleet and
 * once a day, around lunch, pulls off the ring into a paved delivery
 * bay on the inner shoulder at the ring point nearest the Mess
 * (angle -0.66 rad, bay centre radius 34 — fully clear of the asphalt
 * band 35.4..40.6, so traffic passes it instead of queueing behind a
 * truck stopped in the lane). It seeks the bay from 11:55, dwells
 * there delivering, and merges back from 12:40 (employees start
 * "Makan siang" at 12:35). The bay is clear of both zebra crossings,
 * every footpath ribbon and the Mess door corridor.
 */
export const MBG_STOP_ANGLE = -0.66;
export const MBG_BAY_R = 34;
export const MBG_SEEK_FROM = 11 * 60 + 55;
export const MBG_DEPART_FROM = 12 * 60 + 40;

export type ShipRef = {
  group: THREE.Group;
  angle: number;
  // Elliptical sea lane around BOTH islands (centre cx, radii rx/rz):
  // the old circular lanes (r 74/88 around the main island) would have
  // sailed straight through the Barelang Bridge and the second island.
  cx: number;
  rx: number;
  rz: number;
  angSpeed: number; // signed rad/s; opposite signs = opposite lanes
  phase: number;
  bobAmp: number;
};

function wheelSet(
  r: number,
  w: number,
  xs: number[],
  zs: [number, number],
  hubColor = 0x9aa5ad,
  hubScale = 0.42,
): { spin: THREE.Group[]; steer: THREE.Group[]; addTo: (g: THREE.Group) => void } {
  const spin: THREE.Group[] = [];
  const steer: THREE.Group[] = [];
  const geo = new THREE.CylinderGeometry(r, r, w, 14);
  const tyre = mat(0x1c242a, 0.6);
  const hubGeo = new THREE.CylinderGeometry(r * hubScale, r * hubScale, w + 0.02, 10);
  const hubMat = mat(hubColor, 0.35);
  const addTo = (g: THREE.Group) => {
    for (const wz of zs) {
      for (const wx of xs) {
        const pivot = new THREE.Group();
        pivot.position.set(wx, r, wz);
        const spinG = new THREE.Group();
        const wheel = new THREE.Mesh(geo, tyre);
        wheel.rotation.z = Math.PI / 2;
        wheel.castShadow = true;
        spinG.add(wheel);
        const hub = new THREE.Mesh(hubGeo, hubMat);
        hub.rotation.z = Math.PI / 2;
        spinG.add(hub);
        pivot.add(spinG);
        g.add(pivot);
        spin.push(spinG);
        if (wz > 0) steer.push(pivot);
      }
    }
  };
  return { spin, steer, addTo };
}

/** Ambient truck: cab + cargo box, slower and longer than the cars. */
export function makeTruck(cabColor: number): THREE.Group {
  const truck = new THREE.Group();
  const cab = rbox(1.95, 1.15, 1.7, cabColor, 0.12, 0.45);
  cab.position.set(0, 0.95, 2.05);
  truck.add(cab);
  const shield = rbox(1.7, 0.55, 0.06, 0x9fd4e8, 0.03, 0.25);
  shield.position.set(0, 1.25, 2.86);
  shield.rotation.x = -0.18;
  truck.add(shield);
  const box = rbox(2.15, 2.0, 3.9, 0xe8e2d4, 0.08, 0.7);
  box.position.set(0, 1.45, -0.85);
  truck.add(box);
  const boxStripe = rbox(2.17, 0.34, 3.92, cabColor, 0.02, 0.6);
  boxStripe.position.set(0, 0.85, -0.85);
  truck.add(boxStripe);
  const chassis = rbox(1.7, 0.3, 5.6, 0x2b3a42, 0.05, 0.6);
  chassis.position.set(0, 0.5, 0);
  truck.add(chassis);
  const wheels = wheelSet(0.42, 0.3, [-0.95, 0.95], [1.95, -1.95]);
  wheels.addTo(truck);
  truck.userData.wheels = { spin: wheels.spin, steer: wheels.steer, radius: 0.42 };
  const lightGeo = new THREE.BoxGeometry(0.32, 0.13, 0.05);
  for (const s2 of [-0.6, 0.6]) {
    const hl = new THREE.Mesh(lightGeo, HEADLIGHT_MAT);
    hl.position.set(s2, 0.72, 2.92);
    truck.add(hl);
    const tl = new THREE.Mesh(lightGeo, TAILLIGHT_MAT);
    tl.position.set(s2, 0.72, -2.82);
    truck.add(tl);
  }
  return truck;
}

// ---------------------------------------------------------------------------
// Mobil MBG — Badan Gizi Nasional meal-delivery box truck (owner's
// reference photo of the real livery, followed as closely as the
// island's low-poly style allows, with the owner's firm exception:
// NO cartoon eyes/face on the windshield — plain glass like a real
// vehicle). White cab + tall white cargo box; box sides carry the
// round blue/yellow emblem centre-upper, "SATUAN PELAYANAN /
// PEMENUHAN GIZI" in dark-blue capitals below it, a blue-yellow batik
// ornament in the top rear corner and a thick blue strip along the
// bottom with diagonal white slashes at its front end; cab doors carry
// the small emblem + "BADAN GIZI / NASIONAL" over the same blue strip.
// White wheel rims. There is deliberately NO big "MBG" lettering and
// NO "MAKAN BERGIZI GRATIS" text on the body — the owner corrected
// that ("tulisannya salah"); the livery text below is the final text.
// The emblem is drawn simply (blue/yellow ring + central motif), not
// a traced copy of the official logo.
// ---------------------------------------------------------------------------

const MBG_BLUE = "#1d4fa3";
const MBG_DARK_BLUE = "#16365f";
const MBG_YELLOW = "#f2b705";

/** Simple round emblem: blue ring, yellow inner ring, cloche motif. */
function drawMbgEmblem(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = MBG_BLUE;
  g.fill();
  g.beginPath();
  g.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  g.fillStyle = "#ffffff";
  g.fill();
  g.beginPath();
  g.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
  g.strokeStyle = MBG_YELLOW;
  g.lineWidth = r * 0.1;
  g.stroke();
  // Cloche (serving dome) over a plate — the meal motif.
  g.beginPath();
  g.arc(cx, cy + r * 0.18, r * 0.42, Math.PI, 0);
  g.fillStyle = MBG_BLUE;
  g.fill();
  g.beginPath();
  g.arc(cx, cy - r * 0.3, r * 0.1, 0, Math.PI * 2);
  g.fillStyle = MBG_YELLOW;
  g.fill();
  g.fillStyle = MBG_DARK_BLUE;
  g.fillRect(cx - r * 0.55, cy + r * 0.24, r * 1.1, r * 0.1);
  g.restore();
}

/** Blue-yellow batik ornament cluster for the box's top rear corner. */
function drawMbgBatik(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  const rings: [number, number, number, string][] = [
    [0.55, 0.3, 0.3, MBG_BLUE],
    [0.85, 0.55, 0.24, MBG_YELLOW],
    [0.35, 0.62, 0.2, MBG_YELLOW],
    [0.68, 0.82, 0.16, MBG_BLUE],
    [0.12, 0.35, 0.15, MBG_BLUE],
  ];
  for (const [rx, ry, rr, color] of rings) {
    g.beginPath();
    g.arc(x + rx * s, y + ry * s, rr * s, 0, Math.PI * 2);
    g.strokeStyle = color;
    g.lineWidth = s * 0.07;
    g.stroke();
    g.beginPath();
    g.arc(x + rx * s, y + ry * s, rr * s * 0.38, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
  }
  g.restore();
}

/**
 * One box-side livery texture. The two side planes are rotated
 * ±90° (see makeMbgTruck), which already makes canvas text read
 * correctly from BOTH sides — canvas-left is the truck's front on
 * the +x side and its rear on the -x side. So the opposite side
 * must NEVER be drawn with a mirrored canvas transform
 * (translate+scale(-1,1) mirrors the glyphs themselves — that was
 * the "tulisan sisi seberang terbalik cermin" bug). Instead
 * `flipLayout` only relocates the asymmetric ornaments — batik to
 * the canvas-left (still the rear corner once mapped) and the
 * strip slashes to the canvas-right (still the front end) — while
 * emblem and text are drawn normally, unmirrored, on both sides.
 */
function mbgSideTexture(flipLayout: boolean): THREE.CanvasTexture {
  const w = 1024;
  const h = 640;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g) {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    drawMbgBatik(g, flipLayout ? w * 0.01 : w * 0.78, h * 0.02, w * 0.21);
    drawMbgEmblem(g, w * 0.5, h * 0.3, h * 0.17);
    g.fillStyle = MBG_DARK_BLUE;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `800 ${Math.floor(h * 0.105)}px "Plus Jakarta Sans", sans-serif`;
    g.fillText("SATUAN PELAYANAN", w * 0.5, h * 0.58);
    g.fillText("PEMENUHAN GIZI", w * 0.5, h * 0.71);
    // Thick blue strip along the bottom, diagonal white slashes at
    // its front end (canvas-left normally, canvas-right when the
    // layout is flipped for the opposite side — the slash shapes
    // mirror, the text never does).
    g.fillStyle = MBG_BLUE;
    g.fillRect(0, h * 0.845, w, h * 0.115);
    g.fillStyle = "#ffffff";
    const fx = (x: number) => (flipLayout ? w - x : x);
    for (let i = 0; i < 3; i++) {
      const sx = w * (0.035 + i * 0.045);
      g.beginPath();
      g.moveTo(fx(sx), h * 0.96);
      g.lineTo(fx(sx + w * 0.028), h * 0.845);
      g.lineTo(fx(sx + w * 0.05), h * 0.845);
      g.lineTo(fx(sx + w * 0.022), h * 0.96);
      g.closePath();
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Cab-door livery: small emblem + BADAN GIZI / NASIONAL (transparent
 * bg). ONE unmirrored texture serves both doors: the ±90° plane
 * rotations make it read correctly (emblem left of the text, as in
 * the owner's reference) from either side. Mirroring the canvas for
 * the far door was what flipped its lettering.
 */
function mbgDoorTexture(): THREE.CanvasTexture {
  const w = 640;
  const h = 200;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g) {
    drawMbgEmblem(g, h * 0.52, h * 0.5, h * 0.42);
    g.fillStyle = MBG_DARK_BLUE;
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.font = `800 ${Math.floor(h * 0.34)}px "Plus Jakarta Sans", sans-serif`;
    g.fillText("BADAN GIZI", h * 1.08, h * 0.3);
    g.fillText("NASIONAL", h * 1.08, h * 0.72);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Rear double doors: centre seam, handles, emblem + text, blue strip. */
function mbgRearTexture(): THREE.CanvasTexture {
  const w = 640;
  const h = 600;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g) {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    drawMbgEmblem(g, w * 0.5, h * 0.26, h * 0.15);
    g.fillStyle = MBG_DARK_BLUE;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `800 ${Math.floor(h * 0.072)}px "Plus Jakarta Sans", sans-serif`;
    g.fillText("SATUAN PELAYANAN", w * 0.5, h * 0.5);
    g.fillText("PEMENUHAN GIZI", w * 0.5, h * 0.6);
    g.fillStyle = MBG_BLUE;
    g.fillRect(0, h * 0.845, w, h * 0.115);
    // Double-door seam + handles.
    g.fillStyle = "#b9c2cc";
    g.fillRect(w * 0.497, 0, w * 0.006, h * 0.96);
    g.fillStyle = "#44546a";
    g.fillRect(w * 0.44, h * 0.68, w * 0.035, h * 0.09);
    g.fillRect(w * 0.525, h * 0.68, w * 0.035, h * 0.09);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeMbgTruck(): THREE.Group {
  const truck = new THREE.Group();
  truck.name = "mobilMBG";
  const WHITE = 0xf7f5ef;
  // Chassis + tall cargo box (front z +2.56 bumper, rear z -2.44).
  const chassis = rbox(1.7, 0.3, 4.7, 0x2b3a42, 0.05, 0.6);
  chassis.position.set(0, 0.42, 0);
  truck.add(chassis);
  const box = rbox(2.05, 1.95, 3.15, WHITE, 0.05, 0.55);
  box.position.set(0, 1.62, -0.85);
  truck.add(box);
  // Box-side livery planes, just proud of the box walls.
  for (const s of [1, -1] as const) {
    const side = new THREE.Mesh(
      new THREE.PlaneGeometry(3.08, 1.88),
      new THREE.MeshStandardMaterial({ map: mbgSideTexture(s < 0), roughness: 0.55 }),
    );
    side.position.set(s * 1.032, 1.62, -0.85);
    side.rotation.y = (s * Math.PI) / 2;
    truck.add(side);
  }
  const rear = new THREE.Mesh(
    new THREE.PlaneGeometry(1.98, 1.88),
    new THREE.MeshStandardMaterial({ map: mbgRearTexture(), roughness: 0.55 }),
  );
  rear.position.set(0, 1.62, -2.432);
  rear.rotation.y = Math.PI;
  truck.add(rear);
  // Orange marker lights on the box's top front corners.
  for (const s of [-0.85, 0.85]) {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.05), HEADLIGHT_MAT);
    marker.position.set(s, 2.52, 0.74);
    truck.add(marker);
  }
  // Cab: white, lower than the box, big plain windshield (NO eyes).
  const cab = rbox(1.9, 1.3, 1.55, WHITE, 0.1, 0.45);
  cab.position.set(0, 1.02, 1.6);
  truck.add(cab);
  const shield = rbox(1.66, 0.78, 0.06, 0x9fd4e8, 0.03, 0.2);
  shield.position.set(0, 1.38, 2.34);
  shield.rotation.x = -0.16;
  truck.add(shield);
  for (const s of [1, -1] as const) {
    const win = rbox(0.05, 0.52, 0.98, 0x22303a, 0.03, 0.3);
    win.position.set(s * 0.955, 1.42, 1.72);
    truck.add(win);
    // Door livery over the blue strip (strip aligns with the box strip).
    const door = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 0.4),
      new THREE.MeshStandardMaterial({
        map: mbgDoorTexture(),
        transparent: true,
        roughness: 0.55,
      }),
    );
    door.position.set(s * 0.958, 0.98, 1.62);
    door.rotation.y = (s * Math.PI) / 2;
    truck.add(door);
    const strip = rbox(0.04, 0.22, 1.52, 0x1d4fa3, 0.01, 0.55);
    strip.position.set(s * 0.955, 0.76, 1.6);
    truck.add(strip);
    // Black mirror on a short arm.
    const arm = rbox(0.16, 0.05, 0.05, 0x22303a, 0.01);
    arm.position.set(s * 1.0, 1.52, 2.22);
    truck.add(arm);
    const mirror = rbox(0.06, 0.3, 0.16, 0x22303a, 0.02);
    mirror.position.set(s * 1.1, 1.42, 2.22);
    truck.add(mirror);
  }
  // Front: light bumper, dark grille slot, headlights (lamp-cycle).
  const bumper = rbox(1.96, 0.42, 0.26, 0xdfe6ea, 0.08, 0.5);
  bumper.position.set(0, 0.44, 2.44);
  truck.add(bumper);
  const grille = rbox(0.9, 0.16, 0.05, 0x2b3a42, 0.02, 0.5);
  grille.position.set(0, 0.72, 2.4);
  truck.add(grille);
  const lightGeo = new THREE.BoxGeometry(0.34, 0.15, 0.05);
  for (const s of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(lightGeo, HEADLIGHT_MAT);
    hl.position.set(s, 0.72, 2.4);
    truck.add(hl);
    const tl = new THREE.Mesh(lightGeo, TAILLIGHT_MAT);
    tl.position.set(s, 0.52, -2.44);
    truck.add(tl);
  }
  // Wheels: white rims like the reference, axle across, ground contact.
  const wheels = wheelSet(0.36, 0.26, [-0.88, 0.88], [1.72, -1.58], 0xf7f5ef, 0.58);
  wheels.addTo(truck);
  truck.userData.wheels = { spin: wheels.spin, steer: wheels.steer, radius: 0.36 };
  return truck;
}

/** Ambient motorbike WITH a seated big-head rider (same wheel standard). */
export function makeAmbientMoto(bodyColor: number, shirt: number): THREE.Group {
  const g = new THREE.Group();
  const wheels = wheelSet(0.3, 0.11, [0], [0.55, -0.55]);
  wheels.addTo(g);
  g.userData.wheels = { spin: wheels.spin, steer: wheels.steer, radius: 0.3 };
  const frame = rbox(0.24, 0.2, 1.05, bodyColor, 0.06, 0.5);
  frame.position.set(0, 0.52, 0);
  g.add(frame);
  const tank = rbox(0.3, 0.22, 0.5, bodyColor, 0.08, 0.4);
  tank.position.set(0, 0.68, 0.18);
  g.add(tank);
  const seat = rbox(0.3, 0.09, 0.55, 0x22303a, 0.03, 0.7);
  seat.position.set(0, 0.66, -0.3);
  g.add(seat);
  const bar = rbox(0.52, 0.05, 0.05, 0x2b3a42, 0.02, 0.4);
  bar.position.set(0, 0.98, 0.55);
  g.add(bar);
  const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.09, 10), HEADLIGHT_MAT);
  hl.rotation.x = Math.PI / 2;
  hl.position.set(0, 0.82, 0.6);
  g.add(hl);
  const tl = rbox(0.12, 0.07, 0.04, 0x4a0f08, 0.01);
  tl.material = TAILLIGHT_MAT;
  tl.position.set(0, 0.62, -0.86);
  g.add(tl);
  // Rider: seated, hands forward to the bar, big head like everyone else.
  const rider = new THREE.Group();
  for (const s2 of [-1, 1]) {
    const leg = rbox(0.15, 0.5, 0.15, 0x2b3a42, 0.04, 0.8);
    leg.position.set(s2 * 0.17, 0.78, 0.08);
    leg.rotation.x = -0.9;
    rider.add(leg);
    const arm = rbox(0.12, 0.44, 0.12, shirt, 0.04, 0.8);
    arm.position.set(s2 * 0.26, 1.18, 0.32);
    arm.rotation.x = -0.95;
    rider.add(arm);
  }
  const torso = rbox(0.46, 0.55, 0.26, shirt, 0.08, 0.8);
  torso.position.set(0, 1.22, -0.22);
  torso.rotation.x = 0.22;
  rider.add(torso);
  const head = rbox(0.54, 0.54, 0.54, 0xf2c79b, 0.16, 0.65);
  head.position.set(0, 1.78, -0.14);
  head.castShadow = true;
  rider.add(head);
  const hair = rbox(0.56, 0.18, 0.56, 0x22303a, 0.08, 0.8);
  hair.position.set(0, 2.02, -0.15);
  rider.add(hair);
  g.add(rider);
  return g;
}

/** Big cargo ship: hull, deck, bridge, funnel, containers, nav lights. */
export function makeBigShip(): THREE.Group {
  const ship = new THREE.Group();
  const hull = rbox(4.4, 2.2, 17, 0x37474f, 0.3, 0.55);
  hull.position.y = 0.55;
  hull.castShadow = true;
  ship.add(hull);
  const hullStripe = rbox(4.45, 0.4, 17.05, 0xc23b2a, 0.05, 0.6);
  hullStripe.position.y = 1.45;
  ship.add(hullStripe);
  const deck = rbox(4.0, 0.25, 16.2, 0x5d6d74, 0.05, 0.8);
  deck.position.y = 1.75;
  ship.add(deck);
  const bridge = rbox(3.4, 2.6, 3.0, 0xf3ead9, 0.12, 0.7);
  bridge.position.set(0, 3.15, 5.6);
  bridge.castShadow = true;
  ship.add(bridge);
  const windows = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.7, 2.7), SHIP_WINDOW_MAT);
  windows.position.set(0, 3.85, 5.65);
  ship.add(windows);
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 2.2, 12), mat(0xf26b1d, 0.6));
  funnel.position.set(0, 3.4, 2.6);
  ship.add(funnel);
  const contColors = [0x0e7c86, 0xc98a12, 0x7c5cd6];
  contColors.forEach((c, i) => {
    const cont = rbox(3.6, 1.6, 3.3, c, 0.06, 0.65);
    cont.position.set(0, 2.7, -0.6 - i * 3.7);
    cont.castShadow = true;
    ship.add(cont);
  });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.2, 8), mat(0x9aa5ad, 0.4));
  mast.position.set(0, 3.4, 8.1);
  ship.add(mast);
  const mastLight = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), NAV_WHITE_MAT);
  mastLight.position.set(0, 5.05, 8.1);
  ship.add(mastLight);
  const bridgeLight = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), NAV_WHITE_MAT);
  bridgeLight.position.set(0, 4.6, 5.6);
  ship.add(bridgeLight);
  const port = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), NAV_RED_MAT);
  port.position.set(1.85, 3.5, 6.6);
  ship.add(port);
  const starboard = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), NAV_GREEN_MAT);
  starboard.position.set(-1.85, 3.5, 6.6);
  ship.add(starboard);
  const wake = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.26, depthWrite: false }),
  );
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(0, 0.07, -14.2);
  ship.add(wake);
  ship.userData.wake = wake;
  return ship;
}

/** Small fishing boat / speedboat with a little cabin, on the inner lane. */
export function makeSmallBoat(): THREE.Group {
  const boat = new THREE.Group();
  const hull = rbox(1.9, 0.95, 5.4, 0xe8e2d4, 0.18, 0.55);
  hull.position.y = 0.22;
  hull.castShadow = true;
  boat.add(hull);
  const stripe = rbox(1.94, 0.22, 5.44, 0x0e7c86, 0.03, 0.6);
  stripe.position.y = 0.5;
  boat.add(stripe);
  const cabin = rbox(1.35, 0.95, 1.7, 0xf3ead9, 0.1, 0.7);
  cabin.position.set(0, 1.1, 0.3);
  boat.add(cabin);
  const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.42, 1.5), SHIP_WINDOW_MAT);
  win.position.set(0, 1.3, 0.35);
  boat.add(win);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.7, 8), mat(0x9aa5ad, 0.4));
  mast.position.set(0, 1.6, 1.9);
  boat.add(mast);
  const mastLight = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), NAV_WHITE_MAT);
  mastLight.position.set(0, 2.5, 1.9);
  boat.add(mastLight);
  const port = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), NAV_RED_MAT);
  port.position.set(0.78, 1.25, 1.05);
  boat.add(port);
  const starboard = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), NAV_GREEN_MAT);
  starboard.position.set(-0.78, 1.25, 1.05);
  boat.add(starboard);
  const wake = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 6.5),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false }),
  );
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(0, 0.06, -5.9);
  boat.add(wake);
  boat.userData.wake = wake;
  return boat;
}

/**
 * Ships sail elliptical lanes around BOTH islands, clear of both
 * shores, the pier, the lighthouse and the bridge (measured min
 * clearance 5.9 small boat / 15.2 big ship, lanes 7.8 apart): big
 * ship centre (38,0) rx120/rz96, small boat centre (36,0) rx108/rz88.
 * The small lane is pushed out because the main island's south-west
 * bulge (radius ~64 there) clipped a tighter ellipse.
 */
function buildShips(scene: THREE.Scene, refs: { ships: ShipRef[] }) {
  const big = makeBigShip();
  scene.add(big);
  refs.ships.push({ group: big, angle: 2.2, cx: 38, rx: 120, rz: 96, angSpeed: 0.015, phase: 0, bobAmp: 0.06 });
  const small = makeSmallBoat();
  scene.add(small);
  refs.ships.push({ group: small, angle: 5.1, cx: 36, rx: 108, rz: 88, angSpeed: -0.031, phase: 2.1, bobAmp: 0.1 });
}

// ---------------------------------------------------------------------------
// Tunnel: the ring road passes THROUGH the north hill, not over it.
// An arched concrete lining follows the road arc under the hill, with a
// framed portal (stone face + arch trim + wing walls + name sign) at both
// ends, ceiling lights inside, and the road/dashes running straight
// through. The hill mass stays whole above and around the lining.
// ---------------------------------------------------------------------------

function buildTunnel(scene: THREE.Scene) {
  // Find the arc of the ring road that runs under the hill.
  const stepA = 0.004;
  let inside = false;
  let start = 0;
  let t0 = -2.05;
  let t1 = -1.1;
  for (let a = -Math.PI; a <= 0; a += stepA) {
    const x = Math.cos(a) * ROAD_R;
    const z = Math.sin(a) * ROAD_R;
    const dx = (x - HILL.x) / HILL.rx;
    const dz = (z - HILL.z) / HILL.rz;
    const f = dx * dx + dz * dz;
    if (f < 1 && !inside) {
      inside = true;
      start = a;
    } else if (f >= 1 && inside) {
      t0 = start;
      t1 = a;
      break;
    }
  }
  const pad = 0.05;
  const A0 = t0 - pad;
  const A1 = t1 + pad;
  TUNNEL_ARC.a0 = A0;
  TUNNEL_ARC.a1 = A1;

  // --- Arched lining swept along the road arc ------------------------------
  const segsA = 48;
  const prof: [number, number][] = [[3.55, -0.15]];
  const segsP = 14;
  for (let j = 0; j <= segsP; j++) {
    const phi = (j / segsP) * Math.PI;
    prof.push([Math.cos(phi) * 3.55, 0.55 + 2.5 * Math.sin(phi)]);
  }
  prof.push([-3.55, -0.15]);
  const cols = prof.length;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segsA; i++) {
    const a = A0 + ((A1 - A0) * i) / segsA;
    const cx = Math.cos(a) * ROAD_R;
    const cz = Math.sin(a) * ROAD_R;
    const surf = hillSurfaceY(cx, cz);
    // Taper the arch where the hill cover gets thin, so the lining stays
    // buried under the slope and only the portals break the surface.
    const s = THREE.MathUtils.clamp((surf - 1.52 - 0.3) / 3.05, 0.74, 1);
    for (const [u, v] of prof) {
      positions.push(cx + Math.cos(a) * u, 1.52 + (v < 0 ? v : v * s), cz + Math.sin(a) * u);
    }
  }
  for (let i = 0; i < segsA; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const r0 = i * cols + j;
      const r1 = (i + 1) * cols + j;
      indices.push(r0, r1, r0 + 1, r1, r1 + 1, r0 + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const lining = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x868c93, roughness: 0.95, side: THREE.DoubleSide }),
  );
  lining.receiveShadow = true;
  scene.add(lining);

  // Ceiling lights inside: emissive fixtures along the crown + one warm
  // point light mid-tunnel so the inside never reads pitch black.
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cf,
    emissive: 0xffd76a,
    emissiveIntensity: 2.2,
    roughness: 0.4,
  });
  GLOW_MATS.push({ mat: lampMat, kind: "tunnel" });
  const nLamps = 5;
  for (let i = 1; i <= nLamps; i++) {
    const a = A0 + ((A1 - A0) * i) / (nLamps + 1);
    const cx = Math.cos(a) * ROAD_R;
    const cz = Math.sin(a) * ROAD_R;
    const surf = hillSurfaceY(cx, cz);
    const s = THREE.MathUtils.clamp((surf - 1.52 - 0.3) / 3.05, 0.74, 1);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 1.1), lampMat);
    lamp.position.set(cx, 1.52 + 3.05 * s - 0.12, cz);
    lamp.rotation.y = -a;
    scene.add(lamp);
  }
  const midA = (A0 + A1) / 2;
  const tunnelLight = new THREE.PointLight(0xffd9a0, 20, 17, 1.6);
  tunnelLight.name = "lampTunnel";
  tunnelLight.position.set(Math.cos(midA) * ROAD_R, 4.1, Math.sin(midA) * ROAD_R);
  scene.add(tunnelLight);

  // --- Portals at both ends -------------------------------------------------
  function portal(a: number, rotY: number) {
    const g = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(-5.6, -0.25);
    shape.lineTo(5.6, -0.25);
    shape.lineTo(5.6, 5.3);
    shape.lineTo(-5.6, 5.3);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-3.78, -0.25);
    hole.lineTo(-3.78, 0.78);
    hole.absellipse(0, 0.78, 3.78, 2.72, Math.PI, 0, true);
    hole.lineTo(3.78, -0.25);
    hole.closePath();
    shape.holes.push(hole);
    const wall = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.7, bevelEnabled: false }),
      mat(0x9aa0a6, 0.92),
    );
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);
    // Stone trim ring following the arch opening.
    const trim = new THREE.Mesh(
      new THREE.TorusGeometry(3.9, 0.24, 8, 28, Math.PI),
      mat(0x666e75, 0.9),
    );
    trim.scale.y = 2.72 / 3.9;
    trim.position.set(0, 0.78, 0.72);
    g.add(trim);
    // Wing walls angled back into the slope.
    for (const sgn of [-1, 1]) {
      const wing = rbox(3.8, 3.6, 0.55, 0x93989e, 0.06);
      wing.position.set(sgn * 6.6, 1.55, -1.4);
      wing.rotation.y = sgn * 0.55;
      g.add(wing);
    }
    const sign = signPlane("TEROWONGAN", 3.6, 0.62, "#17252b", "#ffd76a");
    sign.position.set(0, 4.55, 0.74);
    g.add(sign);
    g.position.set(Math.cos(a) * ROAD_R, 1.52, Math.sin(a) * ROAD_R);
    g.rotation.y = rotY;
    scene.add(g);
  }
  portal(A0, Math.PI - A0);
  portal(A1, -A1);
}

/** Home bays in the parking lot — vehicles return here, never overlap. */
export const CAR_HOME = { x: PARKING_POS.x + 4.3, z: PARKING_POS.z - 1.4, ry: 0 };
export const MOTO_HOME = { x: PARKING_POS.x + 5.5, z: PARKING_POS.z + 2.3, ry: 0.35 };

function buildVehicles(
  scene: THREE.Scene,
  refs: {
    trafficCar: THREE.Group | null;
    driveCar: THREE.Group | null;
    moto: THREE.Group | null;
    ambient: AmbientVehicle[];
  },
  startMinutes = 8 * 60 + 20,
) {
  // Parked cars in the bays (several colours) + the owner's orange car.
  const parkedColors = [0x2e7ea6, 0xe8e2d4, 0x57a773];
  parkedColors.forEach((c, i) => {
    const car = makeCar(c, 0.92);
    car.position.set(PARKING_POS.x - 4.4 + i * 2.9, 1.56, PARKING_POS.z - 1.4);
    scene.add(car);
  });
  const driveCar = makeCar(0xf26b1d, 0.95, true);
  // The owner's drivable car lives IN the parking lot, centred in the
  // last marked bay — exactly on its bay marking, like the parked cars.
  driveCar.position.set(CAR_HOME.x, 1.56, CAR_HOME.z);
  driveCar.rotation.y = CAR_HOME.ry;
  scene.add(driveCar);
  refs.driveCar = driveCar;

  // Ambient ring-road fleet (owner request): 3 cars, 2 motorbikes with
  // riders, 1 cargo truck and 1 MBG meal-delivery truck — all
  // circulating the SAME direction on the r=38 ring (through the hill
  // tunnel), each with its own cruising speed; the animate loop keeps
  // their spacing and makes them yield. The yellow car stays
  // `trafficCar` for the older diagnostics.
  const addAmbient = (
    group: THREE.Group,
    kind: AmbientVehicle["kind"],
    angle: number,
    cruise: number,
    len: number,
    radius: number,
  ) => {
    group.position.set(Math.cos(angle) * ROAD_R, 1.52, Math.sin(angle) * ROAD_R);
    group.rotation.y = -angle;
    scene.add(group);
    const veh: AmbientVehicle = {
      group,
      kind,
      angle,
      speed: cruise,
      cruise,
      len,
      radius,
      laneR: ROAD_R,
    };
    refs.ambient.push(veh);
    return veh;
  };
  refs.trafficCar = addAmbient(makeCar(0xffd76a, 0.92), "mobil", 0.6, 0.115, 3.3, 1.7).group;
  addAmbient(makeAmbientMoto(0xc23b2a, 0xd64f8e), "motor", 1.55, 0.148, 1.9, 1.1);
  addAmbient(makeCar(0x7fb069, 0.92), "mobil", 2.5, 0.108, 3.3, 1.7);
  addAmbient(makeTruck(0x2e7ea6), "truk", 3.35, 0.082, 5.9, 2.3);
  addAmbient(makeCar(0xd64541, 0.92), "mobil", 4.4, 0.121, 3.3, 1.7);
  addAmbient(makeAmbientMoto(0x2b3a42, 0x0e7c86), "motor", 5.35, 0.142, 1.9, 1.1);
  // Mobil MBG: medium box truck, cruise between the cargo truck and
  // the cars. If the scene opens during the lunch delivery window it
  // starts already stopped in the delivery bay by the Mess.
  const mbg = addAmbient(makeMbgTruck(), "mbg", 0.08, 0.098, 5.0, 2.0);
  mbg.mbgPhase = "keliling";
  mbg.mbgDwell = 0;
  mbg.mbgDeliveredDay = -1;
  if (startMinutes >= MBG_SEEK_FROM && startMinutes < MBG_DEPART_FROM + 5) {
    mbg.angle = MBG_STOP_ANGLE;
    mbg.laneR = MBG_BAY_R;
    mbg.speed = 0;
    mbg.mbgPhase = "antar";
    mbg.group.position.set(
      Math.cos(MBG_STOP_ANGLE) * MBG_BAY_R,
      1.52,
      Math.sin(MBG_STOP_ANGLE) * MBG_BAY_R,
    );
    mbg.group.rotation.y = -MBG_STOP_ANGLE;
  }

  // Motorcycle + bicycle + garden cart.
  //
  // WHEEL ORIENTATION (owner's screenshot bug): a TorusGeometry lies in
  // the XY plane by default — its ring faces ±Z. Placed at the front and
  // back of a bike whose length runs along Z, that made both wheels read
  // as giant rings ACROSS the direction of travel. Every wheel here is
  // rotated Y by 90° so the ring plane is YZ — parallel to the direction
  // of travel, axle across the vehicle (X) — and each wheel lives in a
  // spin group whose X rotation is the rolling motion. The front wheel
  // additionally sits in a steering group that turns with the handlebar.
  function spinWheel(radius: number, tube: number, tyreColor: number): THREE.Group {
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 22), mat(tyreColor, 0.6));
    tyre.rotation.y = Math.PI / 2;
    tyre.castShadow = true;
    spin.add(tyre);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 10), mat(0x9aa5ad, 0.35));
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);
    for (const a of [0, Math.PI / 2]) {
      const spoke = rbox(0.045, radius * 1.7, 0.045, 0x9aa5ad, 0.01);
      spoke.rotation.x = a;
      spin.add(spoke);
    }
    return spin;
  }
  const moto = new THREE.Group();
  const MOTO_WHEEL_R = 0.37; // outer radius incl. tyre tube; axle height
  const rearWheel = spinWheel(0.29, 0.08, 0x1c242a);
  rearWheel.position.set(0, MOTO_WHEEL_R, -0.58);
  moto.add(rearWheel);
  // Steering assembly: front wheel + fork + handlebar + headlight, all
  // turning together around the fork axis.
  const steer = new THREE.Group();
  steer.position.set(0, MOTO_WHEEL_R, 0.58);
  const frontWheel = spinWheel(0.29, 0.08, 0x1c242a);
  steer.add(frontWheel);
  for (const fx of [-0.09, 0.09]) {
    const fork = cyl(0.028, 0.028, 0.72, 0x9aa5ad, 8);
    fork.position.set(fx, 0.3, -0.05);
    fork.rotation.x = 0.18;
    steer.add(fork);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.56, 8), mat(0x22303a, 0.4));
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0.66, -0.12);
  steer.add(bar);
  const headlight = cyl(0.07, 0.09, 0.09, 0xffe9a8, 10);
  headlight.material = HEADLIGHT_MAT;
  headlight.rotation.x = Math.PI / 2;
  headlight.position.set(0, 0.42, 0.07);
  steer.add(headlight);
  moto.add(steer);
  const mBody = rbox(0.3, 0.3, 1.05, 0xe23b2e, 0.07, 0.4);
  mBody.position.set(0, 0.62, 0.02);
  moto.add(mBody);
  const mTank = rbox(0.34, 0.2, 0.45, 0xc22e24, 0.08, 0.4);
  mTank.position.set(0, 0.78, 0.18);
  moto.add(mTank);
  const mSeat = rbox(0.32, 0.1, 0.58, 0x22303a, 0.03);
  mSeat.position.set(0, 0.8, -0.3);
  moto.add(mSeat);
  const mExhaust = cyl(0.045, 0.045, 0.7, 0x9aa5ad, 8);
  mExhaust.rotation.x = Math.PI / 2;
  mExhaust.position.set(0.19, 0.32, -0.25);
  moto.add(mExhaust);
  const mFender = rbox(0.34, 0.05, 0.4, 0xe23b2e, 0.02);
  mFender.position.set(0, 0.78, -0.62);
  moto.add(mFender);
  moto.userData.wheels = { spin: [frontWheel, rearWheel], steer: [steer], radius: MOTO_WHEEL_R };
  // The motorcycle gets its OWN spot on the slab's south-east corner —
  // it used to share the exact coordinates of the orange car.
  moto.position.set(MOTO_HOME.x, 1.56, MOTO_HOME.z);
  moto.rotation.y = MOTO_HOME.ry;
  scene.add(moto);
  refs.moto = moto;

  const bike = new THREE.Group();
  for (const bz of [-0.42, 0.42]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 8, 18), mat(0x44546a, 0.5));
    wheel.rotation.y = Math.PI / 2; // ring plane YZ — rolls along Z, like the moto
    wheel.position.set(0, 0.34, bz);
    bike.add(wheel);
  }
  const bFrame = rbox(0.06, 0.06, 0.85, 0x0e7c86, 0.02, 0.4);
  bFrame.position.y = 0.5;
  bike.add(bFrame);
  const bSeat = rbox(0.22, 0.06, 0.3, 0x22303a, 0.02);
  bSeat.position.set(0, 0.72, -0.25);
  bike.add(bSeat);
  // Bicycle parked on the parking slab's west edge, with the other
  // vehicles — not abandoned on the grass in front of the office. (It
  // used to share its spot with the PARKIR sign post at (6.6, 16.6) —
  // two props stacked in one point.)
  bike.position.set(PARKING_POS.x - 5.9, 1.56, PARKING_POS.z + 1.8);
  bike.rotation.y = 0.7;
  scene.add(bike);

  const cart = new THREE.Group();
  const cBox = rbox(0.95, 0.5, 1.4, 0x2e9e5b, 0.05);
  cBox.position.y = 0.55;
  cart.add(cBox);
  for (const [cx, cz] of [[-0.5, 0.55], [0.5, 0.55], [-0.5, -0.55], [0.5, -0.55]] as const) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.08, 12), mat(0x1c242a, 0.6));
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(cx, 0.19, cz);
    cart.add(wheel);
  }
  const rake = cyl(0.03, 0.03, 1.2, 0xa9743f, 6);
  rake.rotation.z = 0.7;
  rake.position.set(0.2, 1, 0);
  cart.add(rake);
  // Garden cart beside the warehouse it serves — it used to block the
  // musholla's front door, and at (27.2, -0.6) its outer corner still
  // reached radius 28.1, onto the ring road. Now fully inside the ring.
  cart.position.set(26, 1.56, -1.8);
  cart.rotation.y = 1.1;
  scene.add(cart);
}

// ---------------------------------------------------------------------------
// Characters — BIG Kacaurus-style heads for everyone, owner included.
// Large rounded-square matte head, tiny dot eyes / thin brows / small mouth,
// short blocky body. Identity comes from shirt colour, cap, sunglasses.
// ---------------------------------------------------------------------------

const SKIN_TONES = [0xf2c79b, 0xe0ac7e, 0xc98d64, 0xf7cf9f];
const HAIR_COLORS = [0x2b2b2b, 0x453122, 0x1c1c1e, 0x6d4c2f];
const PANTS_COLORS = [0x2b3a42, 0x44546a, 0x5d4630, 0x37474f];

function faceTexture(sunglasses: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (g) {
    g.clearRect(0, 0, 256, 256);
    if (sunglasses) {
      g.fillStyle = "#14181c";
      g.beginPath();
      g.roundRect(28, 92, 200, 62, 26);
      g.fill();
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.beginPath();
      g.roundRect(48, 102, 52, 16, 8);
      g.fill();
    } else {
      g.fillStyle = "#2b2118";
      for (const ex of [78, 178]) {
        g.beginPath();
        g.ellipse(ex, 118, 11, 17, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = "#2b2118";
      g.lineWidth = 7;
      g.lineCap = "round";
      for (const bx of [78, 178]) {
        g.beginPath();
        g.moveTo(bx - 20, 84);
        g.lineTo(bx + 20, 80);
        g.stroke();
      }
    }
    // Small mouth.
    g.strokeStyle = "#7a4a35";
    g.lineWidth = 8;
    g.beginPath();
    g.arc(128, 178, 22, 0.25 * Math.PI, 0.75 * Math.PI);
    g.stroke();
    // Soft cheeks.
    g.fillStyle = "rgba(240,140,110,0.35)";
    for (const cx of [52, 204]) {
      g.beginPath();
      g.ellipse(cx, 160, 16, 10, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  return new THREE.CanvasTexture(canvas);
}

function labelSprite(name: string, color: string): THREE.Sprite {
  const tex = textTexture(name, {
    w: 384,
    h: 88,
    bg: "rgba(23,37,43,0.88)",
    fg: "#ffffff",
    font: `700 44px "Plus Jakarta Sans", sans-serif`,
    radius: 40,
  });
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  sprite.scale.set(2.3, 0.53, 1);
  // NO dot sprite child here anymore. The old version added a tiny
  // "●" sprite as a child of this label sprite — but a child of a
  // Sprite inherits the label's non-uniform scale (2.3 x 0.53), which
  // squished the dot into a flat coloured ELLIPSE, and the child
  // offset landed it away from the character's body: every character
  // (CEO included) trailed a small floating oval in their shirt
  // colour — on the office floor by their desk, beside the musholla
  // pillar, everywhere. The owner flagged it three times. The name
  // pill alone is the label now; shirt colour already identifies the
  // character. (`color` stays in the signature for callers.)
  void color;
  return sprite;
}

type CharRig = {
  group: THREE.Group;
  head: THREE.Group;
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  body: THREE.Mesh;
  label: THREE.Sprite;
};

function makeCharacter(opts: {
  name: string;
  shirt: number;
  seed: number;
  sunglasses?: boolean;
  cap?: boolean;
  spikyHair?: boolean;
}): CharRig {
  const group = new THREE.Group();
  const skin = SKIN_TONES[opts.seed % SKIN_TONES.length] ?? 0xf2c79b;
  const hair = HAIR_COLORS[opts.seed % HAIR_COLORS.length] ?? 0x2b2b2b;
  const pants = PANTS_COLORS[opts.seed % PANTS_COLORS.length] ?? 0x2b3a42;

  const legGeo = new RoundedBoxGeometry(0.19, 0.46, 0.2, 2, 0.05);
  legGeo.translate(0, -0.2, 0);
  const legL = new THREE.Mesh(legGeo, mat(pants, 0.9));
  legL.position.set(-0.13, 0.46, 0);
  const legR = new THREE.Mesh(legGeo.clone(), mat(pants, 0.9));
  legR.position.set(0.13, 0.46, 0);
  legL.castShadow = legR.castShadow = true;
  group.add(legL, legR);

  const body = rbox(0.56, 0.6, 0.34, opts.shirt, 0.09, 0.8);
  body.name = "body";
  body.position.y = 0.76;
  group.add(body);

  const armGeo = new RoundedBoxGeometry(0.16, 0.54, 0.17, 2, 0.06);
  armGeo.translate(0, -0.22, 0);
  const armL = new THREE.Mesh(armGeo, mat(opts.shirt, 0.8));
  armL.position.set(-0.38, 1.0, 0);
  const armR = new THREE.Mesh(armGeo.clone(), mat(opts.shirt, 0.8));
  armR.position.set(0.38, 1.0, 0);
  armL.castShadow = armR.castShadow = true;
  group.add(armL, armR);

  // THE head: big, rounded-square, matte — Kacaurus proportion.
  const head = new THREE.Group();
  const skull = new THREE.Mesh(
    new RoundedBoxGeometry(0.82, 0.76, 0.76, 4, 0.2),
    new THREE.MeshStandardMaterial({ color: skin, roughness: 0.65 }),
  );
  skull.castShadow = true;
  head.add(skull);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.66, 0.6),
    new THREE.MeshBasicMaterial({
      map: faceTexture(!!opts.sunglasses),
      transparent: true,
    }),
  );
  face.position.set(0, -0.02, 0.385);
  head.add(face);
  if (opts.cap) {
    const capTop = cyl(0.43, 0.45, 0.2, 0x2b3a42, 14, 0.7);
    capTop.position.y = 0.4;
    head.add(capTop);
    const brim = rbox(0.55, 0.06, 0.35, 0x2b3a42, 0.02);
    brim.position.set(0, 0.32, 0.48);
    head.add(brim);
  } else if (opts.spikyHair) {
    for (let i = 0; i < 4; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 6), mat(hair, 0.9));
      spike.position.set(-0.27 + i * 0.18, 0.5, (i % 2) * 0.12 - 0.06);
      spike.rotation.z = (i - 1.5) * 0.22;
      spike.castShadow = true;
      head.add(spike);
    }
    const hairBack = rbox(0.84, 0.24, 0.78, hair, 0.09);
    hairBack.position.y = 0.3;
    head.add(hairBack);
  } else {
    const hairTop = rbox(0.85, 0.26, 0.79, hair, 0.1);
    hairTop.position.y = 0.31;
    head.add(hairTop);
  }
  head.position.y = 1.42;
  group.add(head);

  const label = labelSprite(opts.name, `#${opts.shirt.toString(16).padStart(6, "0")}`);
  label.position.y = 2.25;
  group.add(label);

  return { group, head, armL, armR, legL, legR, body, label };
}

function bubbleSprite(): { sprite: THREE.Sprite; redraw: (text: string) => void } {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 288;
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  sprite.scale.set(3.6, 2.0, 1);
  sprite.visible = false;
  const redraw = (text: string) => {
    const g = canvas.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, 512, 288);
    g.fillStyle = "rgba(255,255,255,0.96)";
    g.beginPath();
    g.roundRect(8, 8, 496, 218, 36);
    g.fill();
    g.beginPath();
    g.moveTo(216, 222);
    g.lineTo(256, 272);
    g.lineTo(296, 222);
    g.closePath();
    g.fill();
    g.fillStyle = "#17252b";
    g.font = "600 30px 'Plus Jakarta Sans', sans-serif";
    g.textAlign = "left";
    g.textBaseline = "top";
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let line = "";
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (g.measureText(test).width > 448 && line) {
        lines.push(line);
        line = w;
      } else line = test;
      if (lines.length >= 5) break;
    }
    if (line && lines.length < 5) lines.push(line);
    lines.forEach((l, i) => g.fillText(l, 32, 30 + i * 38));
    tex.needsUpdate = true;
  };
  return { sprite, redraw };
}

// ---------------------------------------------------------------------------
// Ambient life: seagulls, island cat, clouds
// ---------------------------------------------------------------------------

function buildAmbient(
  scene: THREE.Scene,
  refs: {
    gulls: THREE.Group[];
    clouds: THREE.Group[];
    cat: THREE.Group | null;
    swing: THREE.Object3D | null;
    flame: THREE.Object3D | null;
  },
) {
  for (let i = 0; i < 5; i++) {
    const gull = new THREE.Group();
    const bodyG = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mat(0xffffff, 0.7));
    bodyG.scale.set(1, 0.8, 1.7);
    gull.add(bodyG);
    const wingGeo = new THREE.BoxGeometry(1.05, 0.04, 0.34);
    wingGeo.translate(0.52, 0, 0);
    const wingL = new THREE.Mesh(wingGeo, mat(0xf0f4f6, 0.7));
    const wingR = new THREE.Mesh(wingGeo.clone(), mat(0xf0f4f6, 0.7));
    wingR.rotation.y = Math.PI;
    wingL.name = "wingL";
    wingR.name = "wingR";
    gull.add(wingL, wingR);
    gull.userData = {
      r: 24 + i * 4,
      h: 13 + (i % 3) * 2.5,
      speed: 0.14 + i * 0.02,
      phase: i * 1.7,
    };
    scene.add(gull);
    refs.gulls.push(gull);
  }
  // One gull perched on the lighthouse, one on a pier post.
  for (const [x, y, z] of [[35, 6.6, -32], [6.5, 2.2, 49.6]] as const) {
    const gull = new THREE.Group();
    const bodyG = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), mat(0xffffff, 0.7));
    bodyG.scale.set(1, 0.85, 1.5);
    gull.add(bodyG);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 6), mat(0xffb340, 0.7));
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.02, 0.36);
    gull.add(beak);
    gull.position.set(x, y, z);
    scene.add(gull);
  }

  // Island cat wandering near the Mess.
  const cat = new THREE.Group();
  const cBody = rbox(0.34, 0.26, 0.55, 0xe8933a, 0.08);
  cBody.position.y = 0.28;
  cat.add(cBody);
  const cHead = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), mat(0xe8933a, 0.8));
  cHead.position.set(0, 0.45, 0.32);
  cHead.castShadow = true;
  cat.add(cHead);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 5), mat(0xe8933a, 0.8));
    ear.position.set(s * 0.09, 0.6, 0.3);
    cat.add(ear);
  }
  const tail = cyl(0.035, 0.045, 0.5, 0xe8933a, 6);
  tail.position.set(0, 0.45, -0.32);
  tail.rotation.x = 0.7;
  tail.name = "tail";
  cat.add(tail);
  cat.position.set(9, 1.56, -1);
  scene.add(cat);
  refs.cat = cat;

  // Soft drifting clouds.
  for (let i = 0; i < 7; i++) {
    const cloud = new THREE.Group();
    const n = 3 + (i % 3);
    for (let k = 0; k < n; k++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(1.6 + ((k * 7 + i) % 3) * 0.7, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.92 }),
      );
      puff.position.set(k * 2.1 - n, (k % 2) * 0.5, (k % 3) * 0.6);
      puff.scale.y = 0.55;
      cloud.add(puff);
    }
    cloud.position.set(-90 + i * 28, 24 + (i % 3) * 4, -50 + (i % 4) * 26);
    scene.add(cloud);
    refs.clouds.push(cloud);
  }

  refs.swing = scene.getObjectByName("swing") ?? null;
  const fire = scene.getObjectByName("campfire");
  refs.flame = fire?.getObjectByName("flame") ?? null;
}

// ---------------------------------------------------------------------------
// Movement spots per zone
// ---------------------------------------------------------------------------

const DESK_LOCAL: [number, number][] = [
  [-6.8, -1.65], [-3.4, -1.65], [0, -1.65],
  [-6.8, 1.55], [-3.4, 1.55], [0, 1.55],
];

type Spot = {
  pos: THREE.Vector3;
  facing: number;
  pose: "sit" | "stand" | "lie";
  floorY: number;
  // Furniture entry/exit discipline: `approach` is a point in OPEN floor
  // beside/behind the furniture (never inside the desk/chair/bed itself).
  // Trips to this spot end […via, approach, pos] — the final step into
  // the seat is a short sideways step that never crosses the chair back
  // or the desk — and trips AWAY from it start [approach, …via reversed],
  // so nobody ever has to push through their own desk or chair to leave.
  approach?: THREE.Vector3;
  // Indoor aisle chain between the building door and the approach point,
  // in door -> seat order (office desk rows only).
  via?: THREE.Vector3[];
};

// ---------------------------------------------------------------------------
// Mess beds — ONE definition shared by the sleep activity, the resting
// work spot and the CEO's routine, so nobody's bed discipline can drift.
//
// Geometry (buildMess): beds 1-4 along the back wall (centre z -11.4),
// beds 5-8 in front of them (z -8.8), columns x 8.8 / 11.7 / 14.6 / 17.5,
// frame 1.15 wide x 2.1 long, mattress top y 2.17, blanket top 2.21,
// pillow top 2.25 at the north end. The gap between the two rows is only
// 0.5 wide and the old approach point sat in it at the bed's own x — so
// everyone in the back row walked straight THROUGH the front-row bed in
// front of theirs (Sinta through kasur 6, Dimas through kasur 7, Alya
// through kasur 8) coming and going. The approach is now the open
// north-south aisle BESIDE the bed (the 1.75-wide gap between bed
// columns), reached over an indoor aisle chain: door -> south aisle
// (z -6.9, clear of the sofa east edge and the dining chairs) -> east or
// west along it -> north up the column gap -> step sideways into bed.
// Exit is the exact reverse, so waking up never crosses a bed, wardrobe
// or the dining table either.
// ---------------------------------------------------------------------------

/** Group Y while lying: torso underside rests on the blanket (2.21). */
export const LIE_Y = 2.36;
/**
 * Lying anchor offset south of the bed centre. The rig's origin is at
 * the feet and the big head reaches ~1.85 north of it when lying, so
 * the old +0.35 anchor put every back-row head through the back wall
 * (head z -12.5..-12.4 vs wall inner face -12.375) and off the pillow.
 * At +0.94 the feet sit inside the frame foot (bz+1.05), the head
 * centre rests over the pillow (bz-0.47 vs pillow bz-0.925..-0.475)
 * and the hair (reaching bz-0.95) clears the wall inner face.
 */
export const LIE_Z_OFF = 0.94;
/** Lying pitch: horizontal, head very slightly raised on the pillow. */
export const LIE_ROT_X = -Math.PI / 2 + 0.12;

export function bedSpot(bedNumber: number): Spot {
  const n = Math.max(1, bedNumber);
  const col = (n - 1) % 4;
  const bx = MESS_POS.x - 5.2 + col * 2.9;
  const bz = MESS_POS.z - 3.4 + Math.floor((n - 1) / 4) * 2.6;
  // Aisle beside the bed: east gap for the west column (the west gap is
  // inside the side wall), west gap for the others (the east side of
  // column 4 is the bathroom corner). Columns 1 and 2 share the x 10.25
  // aisle, so their approach points stagger in z to avoid overlap.
  const gapX = col === 0 ? bx + 1.45 : bx - 1.45;
  const approachZ = col === 0 ? bz + 0.35 : col === 1 ? bz - 0.35 : bz;
  return {
    pos: new THREE.Vector3(bx, 0, bz),
    facing: 0,
    pose: "lie",
    floorY: LIE_Y,
    approach: new THREE.Vector3(gapX, 0, approachZ),
    via: [new THREE.Vector3(11.3, 0, -6.9), new THREE.Vector3(gapX, 0, -6.9)],
  };
}

export function spotFor(emp: SceneEmployee, kantorIndex: number, meetingIndex: number): Spot {
  const F = 1.72; // building floor height
  switch (emp.zone) {
    case "meeting": {
      const side = meetingIndex % 2 === 0 ? -1 : 1;
      const row = Math.floor(meetingIndex / 2) % 3;
      const mx = OFFICE_POS.x + 6.6 + side * 1.45;
      const mz = OFFICE_POS.z - 2.7 + row * 1.8;
      return {
        pos: new THREE.Vector3(mx, 0, mz),
        facing: side < 0 ? Math.PI / 2 : -Math.PI / 2,
        pose: "sit",
        floorY: F,
        // Step into the meeting chair from the open end of its row, not
        // through the chair back or across the table.
        approach: new THREE.Vector3(mx, 0, mz + (mz < -4.9 ? -0.95 : 0.95)),
      };
    }
    case "pantry":
      return {
        pos: new THREE.Vector3(OFFICE_POS.x - 6.9, 0, OFFICE_POS.z - 3.5),
        facing: Math.PI,
        pose: "stand",
        floorY: F,
      };
    case "mess": {
      const bed = bedSpot(emp.bedNumber ?? 1);
      if (emp.status === "resting") return bed;
      // Standing by their own bed, in the open aisle beside it (the old
      // spot at bz+1.55 stood inside the front-row bed frame for the
      // whole back row).
      const ap = bed.approach ?? bed.pos;
      return {
        pos: ap.clone(),
        facing: Math.atan2(bed.pos.x - ap.x, bed.pos.z - ap.z),
        pose: "stand",
        floorY: F,
        via: bed.via,
      };
    }
    case "parkir":
      return {
        pos: new THREE.Vector3(21.5, 0, 10.6),
        facing: -0.6,
        pose: "stand",
        floorY: 1.5,
      };
    case "lapangan":
      return {
        pos: new THREE.Vector3(-5 + (kantorIndex % 3 - 1) * 2.2, 0, 21 + (kantorIndex % 2) * 2),
        facing: 0.6,
        pose: "stand",
        floorY: 1.5,
      };
    default: {
      const [dx, dz] = DESK_LOCAL[kantorIndex % DESK_LOCAL.length] ?? [-6.8, -1.65];
      const sx = OFFICE_POS.x + dx;
      const sz = OFFICE_POS.z + dz;
      // Approach point: open floor BESIDE the chair, on the side facing
      // the office's central north-south aisle (x -14.7). The final step
      // into the seat is sideways — the chair back (0.33 behind the seat)
      // and the desk (in front) are never crossed. Entry/exit travel the
      // aisle chain: door -> south aisle junction (-14.7, -1.6) -> for
      // the back row also the between-rows corridor (-14.7, -4.65).
      const approach = new THREE.Vector3(sx + (sx < -14.7 ? 0.95 : -0.95), 0, sz);
      const via = [new THREE.Vector3(-14.7, 0, -1.6)];
      if (sz < -4) via.push(new THREE.Vector3(-14.7, 0, -4.65));
      return {
        pos: new THREE.Vector3(sx, 0, sz),
        facing: Math.PI,
        pose: emp.status === "break" ? "stand" : "sit",
        floorY: F,
        approach,
        via,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Daily activity schedule — driven by the simulated office clock.
// Work hours: focus at the desk. Prayer times (approx. Batam/WIB): Muslim
// employees walk to the musholla, non-Muslims keep a quiet break at their
// spot. Lunch at the Mess dining table. Evenings: relax at the Mess,
// nights: sleep in their own beds. The Security guard patrols all day.
// ---------------------------------------------------------------------------

export type ActivityInfo = { key: string; label: string };

const PRAYER_WINDOWS: { name: string; from: number; to: number }[] = [
  { name: "Subuh", from: 4 * 60 + 40, to: 5 * 60 + 25 },
  { name: "Dzuhur", from: 12 * 60, to: 12 * 60 + 35 },
  { name: "Ashar", from: 15 * 60 + 25, to: 16 * 60 },
  { name: "Maghrib", from: 18 * 60 + 10, to: 18 * 60 + 50 },
  { name: "Isya", from: 19 * 60 + 25, to: 20 * 60 + 5 },
];

function prayerAt(minutes: number) {
  return PRAYER_WINDOWS.find((w) => minutes >= w.from && minutes < w.to) ?? null;
}

/** The one sensible activity an employee has at a given sim-clock minute. */
export function activityFor(emp: SceneEmployee, minutes: number): ActivityInfo {
  const isSecurity = emp.presetKey === "security";
  const prayer = prayerAt(minutes);
  const night = minutes >= 21 * 60 + 30 || minutes < 4 * 60 + 40;
  if (isSecurity) {
    if (night) return { key: "patroli", label: "Patroli malam" };
    return { key: "patroli", label: "Patroli" };
  }
  if (prayer) {
    return emp.muslim
      ? { key: "sholat", label: `Sholat ${prayer.name}` }
      : { key: "istirahat", label: "Istirahat (waktu sholat)" };
  }
  if (night) return { key: "tidur", label: "Tidur" };
  if (minutes >= 5 * 60 + 25 && minutes < 6 * 60 + 30) {
    return { key: "istirahat", label: "Persiapan pagi" };
  }
  if (minutes >= 12 * 60 + 35 && minutes < 13 * 60 + 30) {
    return { key: "makan", label: "Makan siang" };
  }
  if (minutes >= 17 * 60 && minutes < 18 * 60 + 10) {
    return { key: "istirahat", label: "Santai sore" };
  }
  if (minutes >= 20 * 60 + 5 && minutes < 21 * 60 + 30) {
    return { key: "istirahat", label: "Santai malam" };
  }
  const breaks: [number, number][] = [
    [9 * 60 + 50, 10 * 60 + 5],
    [14 * 60 + 50, 15 * 60 + 5],
  ];
  if (breaks.some(([a, b]) => minutes >= a && minutes < b)) {
    return { key: "istirahat", label: "Istirahat" };
  }
  return { key: "bekerja", label: "Bekerja" };
}

/** Door waypoints (just OUTSIDE each building's open front). */
const DOORS = {
  kantor: { x: -13, z: 3.4 },
  // NOTE: the Mess door point sits at x 11 — the centre of the front
  // opening (pillars at 7.9 and 14). It used to be x 14, dead in front
  // of the middle pillar: anyone leaving a middle bed walked straight
  // into that pillar and stall-skipped the door. It also used to sit at
  // z -1.6, 1.9 units out on the grass past the floor edge (z -3.5):
  // every Mess trip ended with a grassy diagonal from the door point to
  // the seats/beds. The point now sits just INSIDE the floor line
  // (z -3.55) and the drawn ribbon reaches it, so door <-> seat/bed is
  // all floor — no grass seam at the threshold.
  mess: { x: 11, z: -3.55 },
  musholla: { x: -19, z: 19.9 },
  post: { x: 21.5, z: 11.4 },
};

function doorOf(x: number, z: number): { x: number; z: number } | null {
  if (x > -22.5 && x < -3.5 && z > -10 && z < 2) return DOORS.kantor;
  if (x > 7 && x < 21 && z > -13 && z < -3) return DOORS.mess;
  if (x > -22.7 && x < -15.3 && z > 12.4 && z < 18.6) return DOORS.musholla;
  if (x > 108.4 && x < 119.6 && z > -21.4 && z < 2.4) return { x: 107, z: -9.5 }; // masjid west door
  return null;
}

type ZoneName = "kantor" | "mess" | "musholla" | "parkir" | "dermaga" | "gazebo" | "lapangan" | "luar";

function zoneOf(x: number, z: number): ZoneName {
  if (x > -22.5 && x < -3.5 && z > -10 && z < 2) return "kantor";
  if (x > 7 && x < 21 && z > -13 && z < -3) return "mess";
  if (x > -23.4 && x < -14.6 && z > 11.6 && z < 19.4) return "musholla";
  if (Math.hypot(x + 23, z - 4) < 3.4) return "gazebo";
  if (Math.hypot(x + 5, z - 21) < 5.6) return "lapangan";
  // Parkir covers the slab AND the security post + its path junction:
  // the post spot (21.5, 10.6) used to fall in "luar", so trips to it
  // ignored the hub network and walked one straight line over grass.
  if (x > 4.0 && x < 23.5 && z > 5.0 && z < 18.5) return "parkir";
  if (z > 38 && x > 2 && x < 14) return "dermaga";
  return "luar";
}

/**
 * Hub chains along the paved footpath network (the same polylines
 * buildInfra draws). Cross-zone trips walk these lines instead of
 * cutting across grass, walls or furniture.
 */
export const HUB_ROUTES: Record<string, [number, number][]> = {
  // Musholla trips walk the ONE drawn footpath: plaza junction ->
  // (-9, 11.5) -> (-11, 15) -> (-13.8, 18.4) -> (-16.6, 19.7) -> the
  // front-door terrace (-19, 19.9, added by routeTo as the door point).
  // Every hub sits ON the drawn path and clear of every obstacle
  // circle (the wudhu station moved east/north off this corridor).
  "kantor>musholla": [[-7, 9], [-9, 11.5], [-11, 15], [-13.8, 18.4], [-16.6, 19.7]],
  "musholla>kantor": [[-16.6, 19.7], [-13.8, 18.4], [-11, 15], [-9, 11.5], [-7, 9]],
  // Mess trips go THROUGH the plaza hub: the old chain started at
  // (-1, 5), so the kantor-door -> (-1, 5) leg cut straight across the
  // grass south of the plaza instead of following the two ribbons.
  "kantor>mess": [[-7, 9], [-1, 5], [5, 1], [10, -1.8]],
  "mess>kantor": [[10, -1.8], [5, 1], [-1, 5], [-7, 9]],
  // Parkir trips (destination = the security post) ride the drawn
  // parkir path onto the slab, then the slab's south lane east, up the
  // east edge (west of the barrier-gate base) and along the post
  // connector — never the old diagonal across the parked-car row.
  "kantor>parkir": [[-7, 9], [-4, 10.5], [0, 12], [3.5, 12.8], [5.8, 13.2], [12, 16.8], [16.8, 14.6], [16.9, 11.0], [18.2, 10.8], [19.2, 8.7]],
  "parkir>kantor": [[19.2, 8.7], [18.2, 10.8], [16.9, 11.0], [16.8, 14.6], [12, 16.8], [5.8, 13.2], [3.5, 12.8], [0, 12], [-4, 10.5], [-7, 9]],
  "mess>parkir": [[14, 0.8], [16.5, 2.5], [19, 5.5], [19.2, 8.7]],
  "parkir>mess": [[19.2, 8.7], [19, 5.5], [16.5, 2.5], [14, 0.8]],
  // Pier trips follow the redrawn path east of the field. The ribbon
  // stops at both asphalt edges; the walking line crosses the ring on
  // the zebra ray (atan2(32.5, 4.8)) through the hub at r 38, exactly
  // on the stripes — the only asphalt an NPC ever steps on.
  "kantor>dermaga": [[-7, 9], [-3.5, 12.5], [0.6, 17.2], [1.6, 22.3], [2.4, 27.5], [4.6, 31.16], [5.01, 33.93], [5.55, 37.59], [6.17, 41.75], [7.02, 43.44]],
  "dermaga>kantor": [[7.02, 43.44], [6.17, 41.75], [5.55, 37.59], [5.01, 33.93], [4.6, 31.16], [2.4, 27.5], [1.6, 22.3], [0.6, 17.2], [-3.5, 12.5], [-7, 9]],
  // Field trips branch off the pier path over the drawn spur to the
  // field ring, then step onto the field disc itself.
  "kantor>lapangan": [[-7, 9], [-3.5, 12.5], [0.6, 17.2], [1.6, 22.3], [1.0, 21.6], [0.3, 20.6]],
  "lapangan>kantor": [[0.3, 20.6], [1.0, 21.6], [1.6, 22.3], [0.6, 17.2], [-3.5, 12.5], [-7, 9]],
  // Gazebo trips branch west from the plaza on their own drawn path —
  // no more swinging around the musholla and onto the ring road (the
  // gazebo itself moved inside the ring, to the west garden).
  "kantor>gazebo": [[-7, 9], [-12, 7.6], [-17, 6.4], [-20.4, 5.6]],
  "gazebo>kantor": [[-20.4, 5.6], [-17, 6.4], [-12, 7.6], [-7, 9]],
};

function hubChain(from: ZoneName, to: ZoneName): [number, number][] {
  if (from === to) return [];
  const direct = HUB_ROUTES[`${from}>${to}`];
  if (direct) return direct;
  // Compose via the office plaza hub.
  const a = HUB_ROUTES[`${from}>kantor`] ?? [];
  const b = HUB_ROUTES[`kantor>${to}`] ?? [];
  if (a.length || b.length) return [...a, [-7, 9], ...b];
  return [];
}

/**
 * Re-route a waypoint list around the plaza fountain. The hub network
 * was drawn when the plaza centre (-7, 9) was open paving, so hub
 * chains pass straight through that point — exactly where the basin
 * now stands. This pass replaces every centre hub point with an arc
 * on the fountain walk ring (r 3.1, well inside the plaza disc r 5.6
 * and clear of the basin obstacle r 2.25 + character radius): the leg
 * INTO the arc is a sub-segment of the original leg toward the centre
 * (entry ring point lies on the centre->previous-point ray), the arc
 * itself stays on the plaza paving, and the leg OUT is a sub-segment
 * of the original centre->next leg — so nobody cuts across grass and
 * nobody aims at the water. A plain segment that crosses the walk
 * circle without a centre point (composed/off-network trips) gets the
 * same treatment on the side it passes. The final destination point
 * is always preserved.
 */
export function aroundFountain(
  from: { x: number; z: number },
  pts: THREE.Vector3[],
): THREE.Vector3[] {
  const C = FOUNTAIN;
  const ring = (angle: number) =>
    new THREE.Vector3(
      C.x + Math.cos(angle) * C.walkR,
      0,
      C.z + Math.sin(angle) * C.walkR,
    );
  const arc = (a0: number, a1: number, dir?: number): THREE.Vector3[] => {
    let d = (((a1 - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI) as number;
    if (dir !== undefined && Math.sign(d) !== dir && d !== 0) {
      d -= Math.sign(d) * Math.PI * 2;
    }
    const n = Math.max(1, Math.ceil(Math.abs(d) / 0.6));
    const out: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) out.push(ring(a0 + (d * i) / n));
    return out;
  };
  const all = [new THREE.Vector3(from.x, 0, from.z), ...pts];
  const out: THREE.Vector3[] = [];
  const push = (p: THREE.Vector3) => {
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - p.x, last.z - p.z) < 0.3) return;
    out.push(p);
  };
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1]!;
    const b = all[i]!;
    const da = Math.hypot(a.x - C.x, a.z - C.z);
    const db = Math.hypot(b.x - C.x, b.z - C.z);
    if (db < 0.7) {
      // b is the old plaza-centre hub: swap it for the walk-ring arc
      // from the incoming branch direction to the outgoing one.
      const next = all[i + 1];
      const aAng = Math.atan2(a.z - C.z, a.x - C.x);
      if (next && Math.hypot(next.x - C.x, next.z - C.z) > 0.7) {
        const bAng = Math.atan2(next.z - C.z, next.x - C.x);
        for (const p of arc(aAng, bAng)) push(p);
      } else {
        push(ring(aAng));
      }
      continue;
    }
    if (da < 0.7) {
      // Leaving the centre hub: the previous iteration already ended
      // the arc at the exit ring point on this branch's ray, so the
      // leg to b is on the original path. (If the walker STARTS at
      // the centre, step out to the ring first.)
      if (i === 1) push(ring(Math.atan2(b.z - C.z, b.x - C.x)));
      push(b.clone());
      continue;
    }
    // Plain segment: does it cross the walk circle?
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const len2 = vx * vx + vz * vz;
    const t =
      len2 > 0
        ? Math.max(0, Math.min(1, ((C.x - a.x) * vx + (C.z - a.z) * vz) / len2))
        : 0;
    const cx = a.x + vx * t;
    const cz = a.z + vz * t;
    const closest = Math.hypot(cx - C.x, cz - C.z);
    if (closest < C.walkR - 0.05 && da > C.walkR && db > C.walkR) {
      // Circle intersections of the segment with the walk ring.
      const fx = a.x - C.x;
      const fz = a.z - C.z;
      const bq = 2 * (fx * vx + fz * vz);
      const cq = fx * fx + fz * fz - C.walkR * C.walkR;
      const disc = bq * bq - 4 * len2 * cq;
      if (disc > 0 && len2 > 0) {
        const sq = Math.sqrt(disc);
        const t0 = (-bq - sq) / (2 * len2);
        const t1 = (-bq + sq) / (2 * len2);
        const eAng = Math.atan2(a.z + vz * t0 - C.z, a.x + vx * t0 - C.x);
        const xAng = Math.atan2(a.z + vz * t1 - C.z, a.x + vx * t1 - C.x);
        // Arc on the side the segment passes (sign of cross product);
        // dead-centre crossings take the south side.
        const cross = vx * (C.z - a.z) - vz * (C.x - a.x);
        const dir = cross > 0 ? 1 : -1;
        for (const p of arc(eAng, xAng, dir)) push(p);
        push(b.clone());
        continue;
      }
    }
    push(b.clone());
  }
  return out;
}

/**
 * Waypoint list from the character's current position to a destination:
 * exit through the current building's door, follow the footpath hubs,
 * enter through the destination building's door, then walk to the spot.
 * The mover follows these points IN ORDER (see the animate loop), so a
 * trip kantor -> musholla physically passes the office door, the plaza,
 * the musholla path and the musholla door — never a wall.
 */
export function routeTo(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
  // CEO coming home from the second island / bridge deck (after
  // Jelajah): walk the deck sidewalk back across the Barelang Bridge,
  // then the approach verge to the parking-path junction and the
  // normal hub network from there. Employees never use this — their
  // zones are all on the main island — but the CEO must never walk
  // home across the sea.
  if (from.x > 56 && to.x <= 56) {
    const pts: THREE.Vector3[] = [];
    const door = doorOf(from.x, from.z);
    if (door) pts.push(new THREE.Vector3(door.x, 0, door.z));
    for (const [bx, bz] of [
      [106, 6.5],
      [100.5, 2.9],
      [92, 2.9],
      [72, 2.9],
      [52, 2.9],
      [42, 2.9],
      [34, 2.2],
      [27, 4.2],
      [23.5, 3.8],
      [19, 5.5],
    ] as const) {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(last.x - bx, last.z - bz) < 0.6) continue;
      if (pts.length === 0 && Math.hypot(from.x - bx, from.z - bz) < 0.6) continue;
      pts.push(new THREE.Vector3(bx, 0, bz));
    }
    return [...pts, ...routeTo(new THREE.Vector3(19, 0, 5.5), to)];
  }
  const pts: THREE.Vector3[] = [];
  const push = (x: number, z: number) => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last.x - x, last.z - z) < 0.6) return;
    if (Math.hypot(from.x - x, from.z - z) < 0.6 && pts.length === 0) return;
    pts.push(new THREE.Vector3(x, 0, z));
  };
  const exitDoor = doorOf(from.x, from.z);
  const enterDoor0 = doorOf(to.x, to.z);
  // Same building (desk -> pantry stool, bed -> Mess sofa, rug -> rug):
  // walk straight to the spot INSIDE. The old code always routed out
  // through the front door and back in first, which made short indoor
  // trips look lost and exposed them to every outdoor stall trap.
  if (exitDoor && enterDoor0 && exitDoor.x === enterDoor0.x && exitDoor.z === enterDoor0.z) {
    return [new THREE.Vector3(to.x, 0, to.z)];
  }
  if (exitDoor) push(exitDoor.x, exitDoor.z);
  for (const [hx, hz] of hubChain(zoneOf(from.x, from.z), zoneOf(to.x, to.z))) push(hx, hz);
  const enterDoor = enterDoor0;
  if (enterDoor && (!exitDoor || enterDoor.x !== exitDoor.x || enterDoor.z !== exitDoor.z)) {
    push(enterDoor.x, enterDoor.z);
  }
  push(to.x, to.z);
  if (pts.length === 0) pts.push(new THREE.Vector3(to.x, 0, to.z));
  // Plaza crossings arc around the fountain basin (see aroundFountain).
  return aroundFountain(from, pts);
}

/**
 * Route to a furniture spot WITH its entry discipline: the plain
 * door/hub route, then the spot's indoor aisle chain (…via), then the
 * approach point in open floor, and only then the seat itself. The via
 * chain is ALWAYS used — same-building hops (dining chair -> bed, sofa
 * -> bed) used to skip it and cut straight diagonals through beds and
 * the dining table, which is how people ended up walking over kasur.
 */
export function routeToSpot(from: THREE.Vector3, spot: Spot): THREE.Vector3[] {
  // Already seated/standing at the spot (e.g. first frame after spawn):
  // no entry dance out to the approach point and back.
  if (Math.hypot(from.x - spot.pos.x, from.z - spot.pos.z) < 0.35) return [];
  const pts = routeTo(from, spot.pos);
  if (!spot.approach && !spot.via) return pts;
  const out = pts.slice(0, -1);
  const tail: THREE.Vector3[] = [];
  if (spot.via) tail.push(...spot.via);
  if (spot.approach) tail.push(spot.approach);
  tail.push(spot.pos);
  for (const p of tail) {
    const last = out[out.length - 1] ?? from;
    if (Math.hypot(last.x - p.x, last.z - p.z) < 0.6 && p !== spot.pos) continue;
    out.push(p.clone());
  }
  return out;
}

/**
 * The matching EXIT discipline: when a character is sitting/standing at
 * a furniture spot and a new activity starts, the first steps are the
 * spot's approach point and then its aisle chain in reverse — out of
 * the chair sideways and down the aisle BEFORE the normal door route.
 * Returns [] when the character is not actually at that spot.
 */
export function exitChain(spot: Spot, from: THREE.Vector3): THREE.Vector3[] {
  if (!spot.approach && !spot.via) return [];
  if (Math.hypot(from.x - spot.pos.x, from.z - spot.pos.z) > 1.2) return [];
  const pts: THREE.Vector3[] = spot.approach ? [spot.approach.clone()] : [];
  const rev = (spot.via ?? []).slice().reverse();
  for (const v of rev) {
    if (Math.hypot(v.x - from.x, v.z - from.z) < 0.6) continue;
    pts.push(v.clone());
  }
  return pts;
}

/**
 * Short-stroll destinations for idle work hours: hand-checked OPEN
 * floor points (office aisle junction, between-rows corridor, south
 * floor, meeting-area edge). The old wander picked random points from a
 * rectangle that included the insides of desks, the meeting table and
 * the pantry counter — and, fatally, re-aimed the mover at them on
 * every frame the employee was counted "at" their desk, which locked
 * every employee into a full-speed limit cycle around their own chair
 * (never sitting, never leaving). Strolls are now real waypoint trips:
 * out through the exit chain, pause at the stroll point, back through
 * the entry chain, sit.
 */
const STROLL_POINTS: Record<string, [number, number][]> = {
  kantor: [[-14.7, -4.65], [-16.5, -0.8], [-10.5, -0.5]],
  meeting: [[-14.7, -4.65], [-10.5, -0.5]],
  pantry: [[-16.5, -0.8], [-10.5, -0.5]],
  mess: [[12, -5], [17, -10.05]],
  lapangan: [[-5, 21], [-2, 23.5]],
};

/** World spot for an activity (position, facing, pose, floor height). */
export function activitySpot(emp: SceneEmployee, actKey: string, idx: number): Spot {
  const F = 1.72;
  switch (actKey) {
    case "sholat": {
      const row = Math.floor(idx / 4) % 3;
      const col = idx % 4;
      const px = -19 - 1.95 + col * 1.3;
      const pz = 15.5 - 1.15 + row * 1.35;
      return {
        pos: new THREE.Vector3(px, 0, pz),
        facing: Math.PI,
        pose: "stand",
        floorY: 1.73,
        // Step onto the rug from the south (door side), never across
        // the row in front.
        approach: new THREE.Vector3(px, 0, pz + 0.7),
      };
    }
    case "makan": {
      // The eight real dining chairs in the Mess (three per long side of
      // the table + one at each end) — every seat unique, nobody overlaps.
      const seats: [number, number][] = [
        [17.2, -7.25], [18.2, -7.25], [19.2, -7.25],
        [17.2, -5.55], [18.2, -5.55], [19.2, -5.55],
        [16.5, -6.4], [19.9, -6.4],
      ];
      const si = idx % seats.length;
      const [sx, sz] = seats[si] ?? [17.2, -7.25];
      const facing =
        sz < -7 ? 0 : sz > -5.8 ? Math.PI : sx < 17 ? Math.PI / 2 : -Math.PI / 2;
      // Approach from open floor behind/beside each chair, over an
      // indoor aisle chain — the old door->approach diagonals crossed
      // kasur 8 and the dining table itself (measured in the route sim).
      // North seats squeeze along the z -7.7 corridor between the
      // chair backs (north edge -7.5) and kasur 8's foot (-7.75); the
      // east end seat comes down that same corridor because the
      // bathroom corner blocks the east side. South seats come east
      // along z -4.75, clear of the sofa and the bathroom partition.
      const northVia = [
        new THREE.Vector3(11.3, 0, -6.9),
        new THREE.Vector3(15.65, 0, -6.9),
      ];
      const approach =
        si === 0
          ? new THREE.Vector3(16.35, 0, -7.25)
          : si === 1 || si === 2
            ? new THREE.Vector3(sx, 0, -7.7)
            : si === 6
              ? new THREE.Vector3(15.65, 0, -6.4)
              : si === 7
                ? new THREE.Vector3(20.0, 0, -7.7)
                : new THREE.Vector3(sx, 0, -4.75);
      const via =
        si === 0 || si === 6
          ? northVia
          : si === 1 || si === 2 || si === 7
            ? [
                ...northVia,
                new THREE.Vector3(15.65, 0, -7.7),
                // Corner-cut guard: the 0.35 waypoint-pop radius would
                // otherwise diagonal from (15.65,-7.3) across chair 1.
                new THREE.Vector3(16.6, 0, -7.7),
              ]
            : [new THREE.Vector3(11.3, 0, -4.75)];
      return { pos: new THREE.Vector3(sx, 0, sz), facing, pose: "sit", floorY: F, approach, via };
    }
    case "tidur":
      return bedSpot(emp.bedNumber ?? 1);
    case "istirahat": {
      // Rotate through pantry stools, the Mess sofa corner, and the gazebo.
      const spots: Spot[] = [
        { pos: new THREE.Vector3(-20.8, 0, -7.7), facing: Math.PI, pose: "sit", floorY: F, approach: new THREE.Vector3(-20.8, 0, -6.85) },
        { pos: new THREE.Vector3(-19.7, 0, -7.7), facing: Math.PI, pose: "sit", floorY: F, approach: new THREE.Vector3(-19.7, 0, -6.85) },
        { pos: new THREE.Vector3(-18.6, 0, -7.7), facing: Math.PI, pose: "sit", floorY: F, approach: new THREE.Vector3(-18.6, 0, -6.85) },
        { pos: new THREE.Vector3(9.6, 0, -4.9), facing: 0, pose: "sit", floorY: F, approach: new THREE.Vector3(9.6, 0, -3.9), via: [new THREE.Vector3(11.3, 0, -3.9)] },
        { pos: new THREE.Vector3(-23, 0, 3.1), facing: 0, pose: "sit", floorY: 1.88 },
        { pos: new THREE.Vector3(-23, 0, 5.3), facing: 0.9, pose: "stand", floorY: 1.88 },
        // On the field disc's east edge, right where the drawn spur
        // path meets the field ring. This spot used to sit beside the
        // field bench at (6.6, 19.9) — open grass with NO footpath
        // anywhere near it, so every break trip to it walked ~12 units
        // straight over the lawn. Breaks now happen on the field,
        // reached over the spur like every other destination.
        { pos: new THREE.Vector3(-0.5, 0, 19.8), facing: -0.8, pose: "stand", floorY: 1.53 },
      ];
      return spots[idx % spots.length] ?? spots[0]!;
    }
    default:
      return spotFor(emp, idx, idx);
  }
}

export const PATROL: [number, number][] = [
  [21.5, 10.6], // security post front (end of the post connector path)
  [19, 5.5], // ON the Mess -> post footpath, south of the slab
  [16.8, 14.6], // parking slab, south-east (clear of the gate base)
  [12, 16.8], // parking slab, south lane
  [5.8, 13.2], // parking slab west edge = the parkir path terminus
  [7.02, 43.44], // pier base (across the zebra, on the pier path)
  [-19, 19.9], // musholla door (end of the musholla footpath)
];

/**
 * Waypoint chains BETWEEN consecutive patrol points, following the
 * drawn footpath network centre lines (and the slab lanes / zebra ray
 * where those are the walking surface). The guard used to steer in
 * straight lines point-to-point — post -> pier -> musholla cut across
 * the lawn, the field and the ring road off-zebra. Every leg below is
 * on ribbon / plaza / slab / zebra, verified by the route audit.
 * PATROL_LEGS[i] lists the INTERMEDIATE waypoints from PATROL[i] to
 * PATROL[i+1]; patrolWaypoints appends the target point itself.
 */
export const PATROL_LEGS: [number, number][][] = [
  // post -> path point south of the slab (back along the connector)
  [[20.9, 10.35], [19.2, 8.7]],
  // path point -> slab south-east (connector, slab east edge, gate west side)
  [[19.2, 8.7], [18.2, 10.8], [16.9, 11.0]],
  // slab south-east -> slab south lane (straight over the slab)
  [],
  // slab south lane -> slab west edge (straight over the slab)
  [],
  // slab west edge -> pier base (parkir path, plaza, pier path, zebra)
  [[3.5, 12.8], [0, 12], [-4, 10.5], [-7, 9], [-3.5, 12.5], [0.6, 17.2], [1.6, 22.3], [2.4, 27.5], [4.6, 31.16], [5.01, 33.93], [5.55, 37.59], [6.17, 41.75]],
  // pier base -> musholla door (zebra back, pier path, plaza, musholla path)
  [[6.17, 41.75], [5.55, 37.59], [5.01, 33.93], [4.6, 31.16], [2.4, 27.5], [1.6, 22.3], [0.6, 17.2], [-3.5, 12.5], [-7, 9], [-9, 11.5], [-11, 15], [-13.8, 18.4], [-16.6, 19.7]],
  // musholla door -> post (musholla path, plaza, parkir path, slab lanes, connector)
  [[-16.6, 19.7], [-13.8, 18.4], [-11, 15], [-9, 11.5], [-7, 9], [-4, 10.5], [0, 12], [3.5, 12.8], [5.8, 13.2], [12, 16.8], [16.8, 14.6], [16.9, 11.0], [18.2, 10.8], [19.2, 8.7], [20.9, 10.35]],
];

/** Full waypoint list for the patrol leg starting at PATROL[fromIdx]. */
export function patrolWaypoints(fromIdx: number): THREE.Vector3[] {
  const pts = (PATROL_LEGS[fromIdx] ?? []).map(
    ([x, z]) => new THREE.Vector3(x, 0, z),
  );
  const next = PATROL[(fromIdx + 1) % PATROL.length] ?? [21.5, 10.6];
  pts.push(new THREE.Vector3(next[0], 0, next[1]));
  // Patrol legs through the plaza arc around the fountain basin.
  const start = PATROL[fromIdx] ?? [21.5, 10.6];
  return aroundFountain({ x: start[0], z: start[1] }, pts);
}

// The owner avatar (Habibi, the CEO) lives the same daily cycle as the
// team whenever the owner is NOT exploring: he works, prays, eats, rests
// and sleeps by the simulated clock. His work spot is the head chair of
// the meeting table (the six desks belong to the six team members), and
// his Mess bed is bed 8 — the one bed no employee is assigned.
const OWNER_EMP: SceneEmployee = {
  id: 0,
  name: "Habibi",
  role: "CEO / Direktur Kreatif",
  presetKey: "ceo",
  zone: "kantor",
  bedNumber: 8,
  color: "#f26b1d",
  status: "idle",
  muslim: true,
};

const OWNER_WORK_SPOT: Spot = {
  pos: new THREE.Vector3(OFFICE_POS.x + 5.15, 0, OFFICE_POS.z - 0.9),
  facing: Math.PI / 2,
  pose: "sit",
  floorY: 1.72,
  // Head-of-table chair: step in from the open south end of its row.
  approach: new THREE.Vector3(OFFICE_POS.x + 5.15, 0, OFFICE_POS.z - 0.9 + 0.95),
  // Door-side aisle point: without it the CEO's exit cut diagonally
  // from his chair to the door point and stepped off the floor edge
  // ~1.1 units west of the footpath ribbon start — a short grass
  // crossing on every trip. Via the aisle point he leaves through the
  // door opening exactly on the ribbon.
  via: [new THREE.Vector3(-13.5, 0, 0.5)],
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

type CharState = {
  rig: CharRig;
  bubble: ReturnType<typeof bubbleSprite>;
  bubbleText: string;
  bubbleUntil: number;
  target: THREE.Vector3;
  spot: Spot;
  wanderAt: number;
  patrolIdx: number;
  patrolPauseUntil: number;
  phase: number;
  name: string;
  data: SceneEmployee;
  waypoints: THREE.Vector3[];
  activityKey: string;
  activityLabel: string;
  atSpot: boolean;
  // Stall recovery: last frame's position + how long the mover has been
  // trying to move without actually moving. A waypoint that cannot be
  // reached (blocked by geometry the router didn't know about) is
  // SKIPPED after a few seconds instead of being pushed against for the
  // whole activity window — the old behaviour that froze employees in
  // place ("nyangkut") whenever one waypoint was bad.
  lastX: number;
  lastZ: number;
  stillTime: number;
  relaxed: boolean;
  // Sleep pose: `settled` latches once the employee has arrived at
  // their bed, because the lying anchor sits LIE_Z_OFF south of the
  // bed-centre spot — without the latch the next frame measured
  // toSpot=0.88 > 0.3, declared "not arrived", stood them back up and
  // walked them to the centre, then lay them down again: the
  // "tidurnya berdiri" limit cycle. `lieBlend` 0=standing, 1=lying,
  // eased both ways so climbing in and getting up are smooth.
  settled: boolean;
  lieBlend: number;
  // Idle-work stroll state machine: 0 = at the desk spot, 1 = walking
  // out to a stroll point, 2 = pausing at the stroll point, 3 = walking
  // back to the desk. Driven entirely through waypoints — see the mover.
  strollPhase: number;
  strollPoint: THREE.Vector3 | null;
  strollUntil: number;
};

const FOCUS_VIEWS: Record<FocusZone, { pos: [number, number, number]; tgt: [number, number, number] }> = {
  // Wide: BOTH islands + the Barelang Bridge between them.
  pulau: { pos: [36, 94, 140], tgt: [36, 0, 0] },
  kantor: { pos: [-13, 6.8, 9.5], tgt: [-13, 1.5, -4] },
  mess: { pos: [14, 6.2, 4.5], tgt: [14, 1.5, -8] },
  parkir: { pos: [24.5, 5.5, 19.5], tgt: [16.5, 1.4, 10.5] },
  dermaga: { pos: [24, 10, 74], tgt: [8, 0.8, 50] },
  // Bridge + masjid + Welcome hill from the south-west (the side the
  // landmarks face), close enough to read the letters.
  barelang: { pos: [52, 24, 54], tgt: [94, 3, -2] },
};

// ---------------------------------------------------------------------------
// Wall collision: REAL wall segments, not building bounding boxes.
// Each solid wall (back / side / front pillars) is a thin box with a local
// gap list for door openings; characters slide along walls and pass only
// through the openings. Front colonnades are open between pillars, so the
// office / Mess / musholla fronts are wide-open door corridors.
// ---------------------------------------------------------------------------

type WallSeg = {
  // `axis` names the FIXED coordinate: axis "z" is a wall lying on the
  // line z = fixed, spanning x in [from, to], and it blocks Z movement.
  // axis "x" is a wall on the line x = fixed, spanning z in [from, to],
  // blocking X movement. (An earlier version of the resolver read this
  // transposed — real walls let everyone through and phantom walls
  // blocked empty air. That was the "karyawan tembus dinding" bug.)
  axis: "x" | "z";
  fixed: number;
  from: number;
  to: number;
  gaps: [number, number][];
};

const WALLS: WallSeg[] = [
  // Office (x -22..-4, z -9.5..1.5): solid back + sides; the front is an
  // open colonnade — only the four pillars (world x -21.6, -16, -10, -4.4)
  // are solid, the spans between them are the door corridor.
  { axis: "z", fixed: -9.5, from: -22, to: -4, gaps: [] },
  { axis: "x", fixed: -22, from: -9.5, to: 1.5, gaps: [] },
  { axis: "x", fixed: -4, from: -9.5, to: 1.5, gaps: [] },
  { axis: "z", fixed: 1.5, from: -21.8, to: -21.4, gaps: [] },
  { axis: "z", fixed: 1.5, from: -16.2, to: -15.8, gaps: [] },
  { axis: "z", fixed: 1.5, from: -10.2, to: -9.8, gaps: [] },
  { axis: "z", fixed: 1.5, from: -4.6, to: -4.2, gaps: [] },
  // Mess (x 7.5..20.5, z -12.5..-3.5): back + sides solid; front pillars
  // at world x 7.9, 14, 20.1 are the only solid parts of the front.
  { axis: "z", fixed: -12.5, from: 7.5, to: 20.5, gaps: [] },
  { axis: "x", fixed: 7.5, from: -12.5, to: -3.5, gaps: [] },
  { axis: "x", fixed: 20.5, from: -12.5, to: -3.5, gaps: [] },
  { axis: "z", fixed: -3.5, from: 7.7, to: 8.1, gaps: [] },
  { axis: "z", fixed: -3.5, from: 13.8, to: 14.2, gaps: [] },
  { axis: "z", fixed: -3.5, from: 19.9, to: 20.3, gaps: [] },
  // Musholla (x -22.2..-15.8, z 12.9..18.1): back + sides solid; front
  // pillars at world x -21.85 and -16.15 only.
  { axis: "z", fixed: 12.9, from: -22.2, to: -15.8, gaps: [] },
  { axis: "x", fixed: -22.2, from: 12.9, to: 18.1, gaps: [] },
  { axis: "x", fixed: -15.8, from: 12.9, to: 18.1, gaps: [] },
  { axis: "z", fixed: 18.1, from: -22.05, to: -21.65, gaps: [] },
  { axis: "z", fixed: 18.1, from: -16.35, to: -15.95, gaps: [] },
  // Warehouse (axis-aligned approximation of the rotated hut): back +
  // sides solid, front pillars leave a centre door gap (22.4..24.6).
  { axis: "z", fixed: -5.3, from: 21.2, to: 25.8, gaps: [] },
  { axis: "x", fixed: 21.2, from: -5.3, to: -1.7, gaps: [] },
  { axis: "x", fixed: 25.8, from: -5.3, to: -1.7, gaps: [] },
  { axis: "z", fixed: -1.7, from: 21.2, to: 22.4, gaps: [] },
  { axis: "z", fixed: -1.7, from: 24.6, to: 25.8, gaps: [] },
  // Toilet hut (closed box, approximated axis-aligned).
  { axis: "z", fixed: -13.2, from: -25.5, to: -22.5, gaps: [] },
  { axis: "z", fixed: -10.8, from: -25.5, to: -22.5, gaps: [] },
  { axis: "x", fixed: -25.5, from: -13.2, to: -10.8, gaps: [] },
  { axis: "x", fixed: -22.5, from: -13.2, to: -10.8, gaps: [] },
  // Masjid Sultan Mahmud Riayat Syah (x 108.75..119.25, z -21..2):
  // west facade solid except the centre door gap (z -10.6..-8.4);
  // east/north/south solid. The annex wing (x 119.3..125.5,
  // z -17..-2) is a closed box. The name-letter fence on the plaza's
  // west edge is solid along its span, with the entry gap south of it.
  { axis: "x", fixed: 108.75, from: -21, to: 2, gaps: [[-10.6, -8.4]] },
  { axis: "x", fixed: 119.25, from: -21, to: 2, gaps: [] },
  { axis: "z", fixed: -21, from: 108.75, to: 119.25, gaps: [] },
  { axis: "z", fixed: 2, from: 108.75, to: 119.25, gaps: [] },
  { axis: "x", fixed: 119.3, from: -17, to: -2, gaps: [] },
  { axis: "x", fixed: 125.5, from: -17, to: -2, gaps: [] },
  { axis: "z", fixed: -17, from: 119.3, to: 125.5, gaps: [] },
  { axis: "z", fixed: -2, from: 119.3, to: 125.5, gaps: [] },
  { axis: "x", fixed: 99.6, from: -20, to: -3, gaps: [] }, // south end clear of the bridge exit lane
];

function inGap(w: WallSeg, v: number): boolean {
  for (const [g0, g1] of w.gaps) {
    if (v > g0 && v < g1) return true;
  }
  return false;
}

/**
 * Resolve a step from (px, pz) to (nx, nz) against the wall segments:
 * each axis is resolved separately, so the mover SLIDES along walls and
 * only crosses a wall line inside a door gap or between front pillars.
 * `half` is the mover's body radius (0.28 people, ~0.95 a car).
 */
export function resolveWalls(px: number, pz: number, nx: number, nz: number, half = 0.28): [number, number] {
  // A step is blocked ONLY when it crosses the wall line, or when it
  // would end inside the mover's body radius while approaching. Moving
  // AWAY from a wall is always allowed.
  //
  // The previous version had a second branch — "within 0.55 of the wall
  // and |next| > |prev| -> snap back to 0.28" — that glued movers to
  // walls: anyone who crossed a wall/pillar line in small steps landed
  // in that band on the far side and could then NEVER walk away from
  // the wall perpendicularly again (proven stall: musholla east wall at
  // (-15.52, 14.5), Mess front pillar at (14, -3.7)). Combined with the
  // first branch only firing from >0.55 away, pillars could also be
  // crept through. Both defects are gone: crossing is blocked at ANY
  // distance, leaving is never blocked.
  for (const w of WALLS) {
    if (w.axis === "z") {
      // Wall on the line z = fixed, spanning x in [from, to]: blocks Z.
      if (nx < w.from || nx > w.to) continue;
      if (inGap(w, nx)) continue;
      const prevSide = pz - w.fixed;
      const nextSide = nz - w.fixed;
      if (prevSide === 0) {
        if (nextSide !== 0) nz = w.fixed - Math.sign(nextSide) * half;
      } else if (Math.sign(nextSide) !== Math.sign(prevSide)) {
        // Crossing the line this step: stop at body radius on our side.
        nz = w.fixed + Math.sign(prevSide) * half;
      } else if (Math.abs(nextSide) < half && Math.abs(nextSide) < Math.abs(prevSide)) {
        // Approaching into body radius: hold at body radius.
        nz = w.fixed + Math.sign(prevSide) * half;
      }
    } else {
      // Wall on the line x = fixed, spanning z in [from, to]: blocks X.
      if (nz < w.from || nz > w.to) continue;
      if (inGap(w, nz)) continue;
      const prevSide = px - w.fixed;
      const nextSide = nx - w.fixed;
      if (prevSide === 0) {
        if (nextSide !== 0) nx = w.fixed - Math.sign(nextSide) * half;
      } else if (Math.sign(nextSide) !== Math.sign(prevSide)) {
        nx = w.fixed + Math.sign(prevSide) * half;
      } else if (Math.abs(nextSide) < half && Math.abs(nextSide) < Math.abs(prevSide)) {
        nx = w.fixed + Math.sign(prevSide) * half;
      }
    }
  }
  return [nx, nz];
}

function distToSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  const t = len2 === 0 ? 0 : THREE.MathUtils.clamp(((px - ax) * abx + (pz - az) * abz) / len2, 0, 1);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

/**
 * True when a vehicle of radius `rad` centred at (x, z) would touch any
 * wall segment, obstacle, parked/moving vehicle, the hillside (outside
 * the tunnel corridor), or run off the island.
 */
export function vehicleCollides(x: number, z: number, rad: number, others: { x: number; z: number; r: number }[]): boolean {
  for (const w of WALLS) {
    const d =
      w.axis === "z"
        ? distToSeg(x, z, w.from, w.fixed, w.to, w.fixed)
        : distToSeg(x, z, w.fixed, w.from, w.fixed, w.to);
    if (d < rad + 0.08) return true;
  }
  for (const o of OBSTACLES) {
    if (Math.hypot(x - o.x, z - o.z) < o.r + rad) return true;
  }
  for (const o of others) {
    if (Math.hypot(x - o.x, z - o.z) < o.r + rad) return true;
  }
  if (hillBlocked(x, z)) return true;
  // Welcome hill is pedestrian-only, like the main island's tunnel hill.
  {
    const dx = (x - WELCOME_HILL.x) / (WELCOME_HILL.rx - 1.2);
    const dz = (z - WELCOME_HILL.z) / (WELCOME_HILL.rz - 1.2);
    if (dx * dx + dz * dz < 1) return true;
  }
  // Masjid plaza is pedestrian-only, but the block starts north of
  // the roundabout's circulation lane (z -3.8) so vehicles can still
  // loop the roundabout and exit west onto the bridge.
  if (x > 100.5 && x < 108.9 && z > -20.4 && z < -3.8) return true;
  // Land bound: main island, OR the bridge deck corridor (centre bound
  // keeps the vehicle body inside the railing: 3.85 - rad), OR the
  // second island. Everywhere else is sea.
  const r = Math.hypot(x, z);
  if (r <= islandRadius(Math.atan2(z, x)) - 5.2) return false;
  if (x >= 33 && x <= 106 && Math.abs(z - BRIDGE.z) <= 3.85 - rad) return false;
  const dx2 = x - ISLE2.x;
  const dz2 = z - ISLE2.z;
  if (Math.hypot(dx2, dz2) <= isle2Radius(Math.atan2(dz2, dx2)) - 4.4) return false;
  return true;
}

/**
 * Starting minute for the simulated office clock. Default 08:20. A
 * diagnostic `?jam=HH:MM` (or `?jam=<minutes>`) query parameter may set
 * it — that is the supported way to inspect the day-night lighting at a
 * specific hour (subuh / maghrib / malam) without waiting.
 */
function initialClockMinutes(): number {
  try {
    const raw = new URLSearchParams(window.location.search).get("jam");
    if (raw) {
      const colon = raw.match(/^(\d{1,2}):(\d{2})$/);
      if (colon) {
        const mins = Number(colon[1]) * 60 + Number(colon[2]);
        if (mins >= 0 && mins < 1440) return mins;
      }
      const asNum = Number(raw);
      if (Number.isFinite(asNum) && asNum >= 0 && asNum < 1440) return asNum;
    }
  } catch {
    // No location access — fall through to the default.
  }
  return 8 * 60 + 20;
}

export function IslandScene(props: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const debugRef = useRef<HTMLParagraphElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const worldRef = useRef<{
    scene: THREE.Scene;
    chars: Map<number, CharState>;
    owner: CharRig & { bubble?: undefined };
    ownerPos: THREE.Vector3;
    ownerY: number;
    yaw: number;
    camD: number;
    camH: number;
    jumpY: number;
    jumpVy: number;
    drive: { kind: VehicleKind | null; angle: number; speed: number };
    nearVehicle: VehicleKind | null;
    returnPoint: THREE.Vector3 | null;
    returning: boolean;
    routine: {
      key: string;
      label: string;
      spot: Spot;
      waypoints: THREE.Vector3[];
      wanderAt: number;
      lastX: number;
      lastZ: number;
      stillTime: number;
      lieBlend: number;
    };
    selectRing: THREE.Mesh;
    interiorLights: { light: THREE.PointLight; base: number; kind: string }[];
    seaMat: THREE.MeshStandardMaterial | null;
    cloudMats: THREE.MeshStandardMaterial[];
    sunSprite: THREE.Sprite;
    moonSprite: THREE.Sprite;
    starMat: THREE.PointsMaterial;
    fps: number;
    clockHands: { hour: THREE.Object3D | null; minute: THREE.Object3D | null };
  } | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const clockRef = useRef({ minutes: initialClockMinutes(), lastSent: "" });
  const speedRef = useRef(1);

  // Simulation clock speed is adjusted from the keyboard-free UI in App via
  // a custom event, keeping this component self-contained. A matching
  // "office-clock-set" event (and the __office.setClock diagnostic hook)
  // jumps the simulated time — used to verify the day-night lighting at
  // any hour without waiting for the clock to crawl there.
  useEffect(() => {
    const onSpeed = (e: Event) => {
      const v = (e as CustomEvent<number>).detail;
      if (typeof v === "number") speedRef.current = v;
    };
    const onSet = (e: Event) => {
      const v = (e as CustomEvent<number>).detail;
      if (typeof v === "number" && Number.isFinite(v)) {
        clockRef.current.minutes = ((v % 1440) + 1440) % 1440;
      }
    };
    window.addEventListener("office-clock-speed", onSpeed);
    window.addEventListener("office-clock-set", onSet);
    return () => {
      window.removeEventListener("office-clock-speed", onSpeed);
      window.removeEventListener("office-clock-set", onSet);
    };
  }, []);

  // --- Scene setup (once) ---------------------------------------------------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setError("WebGL tidak tersedia di perangkat ini, jadi pulau 3D tidak bisa ditampilkan.");
      return;
    }
    let disposed = false;
    let raf = 0;
    try {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      // Shadows MUST track their owners every frame: the old frozen
      // shadow map (refreshed ~2.5x/second) made character shadows jump
      // in visible steps (owner's complaint: "bayangan patah-patah").
      // autoUpdate stays ON and the cost is contained instead by a
      // tight shadow frustum around the island (below) at 1024px, which
      // also gives denser texels = softer, less shimmery edges.
      renderer.shadowMap.autoUpdate = true;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      mount.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x9fd8e8);
      scene.fog = new THREE.Fog(0x9fd8e8, 130, 230);

      const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 500);
      camera.position.set(45, 38, 55);
      // Diagnostic `?kamera=mbg` / `?kamera=mess` (same spirit as
      // `?jam=`): start framed on the MBG delivery bay (combine with
      // `?jam=12:25` to catch it stopped delivering) or on the Mess
      // interior (combine with `?jam=23:00` to see the team lying in
      // their beds). The framing holds until the user drags or taps a
      // zone button.
      let diagCam = false;
      let kameraParam = "";
      try {
        kameraParam = new URLSearchParams(window.location.search).get("kamera") ?? "";
      } catch {
        kameraParam = "";
      }
      if (kameraParam === "mbg") {
        diagCam = true;
        camera.position.set(33.5, 6.5, -33.4);
      } else if (kameraParam === "mess") {
        diagCam = true;
        camera.position.set(14, 8, 1);
      } else if (kameraParam === "pancuran") {
        // Looking down at the bundaran from the south-west, the angle
        // of the owner's screenshot: fountain centred, signpost at the
        // far edge, footpaths connecting around the basin.
        diagCam = true;
        camera.position.set(-15.5, 12.5, 19.5);
      } else if (kameraParam === "barelang") {
        // Wide aerial: both islands + bridge (the Pulau focus framing).
        diagCam = true;
        camera.position.set(36, 94, 140);
      } else if (kameraParam === "masjid") {
        // Masjid facade + name letters + Welcome hill from the bridge.
        diagCam = true;
        camera.position.set(72, 13, 30);
      } else if (kameraParam === "dek") {
        // On the bridge deck looking east at both pylons + second island
        // (pair with ?ceo=dek to stand the CEO on the deck).
        diagCam = true;
        camera.position.set(56, 9.5, 13);
      }

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 1, 0);
      if (kameraParam === "mbg") {
        controls.target.set(
          Math.cos(MBG_STOP_ANGLE) * MBG_BAY_R,
          2.2,
          Math.sin(MBG_STOP_ANGLE) * MBG_BAY_R,
        );
      } else if (kameraParam === "mess") {
        controls.target.set(14, 1.8, -9);
      } else if (kameraParam === "pancuran") {
        controls.target.set(FOUNTAIN.x, 2.2, FOUNTAIN.z);
      } else if (kameraParam === "barelang") {
        controls.target.set(36, 0, 0);
      } else if (kameraParam === "masjid") {
        controls.target.set(106, 4, -4);
      } else if (kameraParam === "dek") {
        controls.target.set(74, 6, 0);
      }
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.maxPolarAngle = Math.PI / 2 - 0.05;
      controls.minDistance = 7;
      controls.maxDistance = 215; // wide enough to frame both islands
      // PAN is a first-class gesture here, not a hidden extra: right-drag
      // pans, two-finger touch pans+dollys, Shift+drag pans, and the
      // "Mode Geser" toggle in the dock switches the primary drag to pan.
      controls.enablePan = true;
      controls.panSpeed = 1.1;
      controls.screenSpacePanning = false;
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      controls.autoRotate =
        !diagCam && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      controls.autoRotateSpeed = 0.35;
      const stopAuto = () => { controls.autoRotate = false; };
      renderer.domElement.addEventListener("pointerdown", stopAuto, { once: true });

      const hemi = new THREE.HemisphereLight(0xcfeeff, 0x57a773, 0.75);
      scene.add(hemi);
      // One directional light plays both sun and moon: the animate loop
      // moves it along the daylight arcs every frame, so shadow
      // direction/length sweep continuously with the simulated hour.
      const sun = new THREE.DirectionalLight(0xfff2d8, 1.6);
      sun.position.set(77, 60, 28);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      // Frustum centred between the two islands (target x 32) and
      // widened ±52 -> ±82 so the bridge, masjid and Welcome hill cast
      // and receive real shadows too, at the same 1024 map.
      sun.target.position.set(32, 0, 0);
      sun.shadow.camera.left = -82;
      sun.shadow.camera.right = 82;
      sun.shadow.camera.top = 82;
      sun.shadow.camera.bottom = -82;
      sun.shadow.camera.far = 380;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.03;
      sun.shadow.radius = 3;
      scene.add(sun);
      scene.add(sun.target);

      const animated = { foam: [] as THREE.Mesh[], boats: [] as THREE.Group[], buoy: null as THREE.Mesh | null };
      const vehRefs = {
        trafficCar: null as THREE.Group | null,
        driveCar: null as THREE.Group | null,
        moto: null as THREE.Group | null,
        ambient: [] as AmbientVehicle[],
      };
      const ambRefs = {
        gulls: [] as THREE.Group[],
        clouds: [] as THREE.Group[],
        cat: null as THREE.Group | null,
        swing: null as THREE.Object3D | null,
        flame: null as THREE.Object3D | null,
        ships: [] as ShipRef[],
        fountain: null as FountainRefs | null,
      };
      CUTAWAYS.length = 0;
      GLOW_MATS.length = 0;
      buildTerrain(scene, animated);
      buildNature(scene);
      buildMaritime(scene, animated);
      buildOffice(scene);
      buildMess(scene);
      buildInfra(scene);
      buildBatam(scene);
      buildFountain(scene, ambRefs);
      buildTunnel(scene);
      buildVehicles(scene, vehRefs, clockRef.current.minutes);
      buildShips(scene, ambRefs);
      buildAmbient(scene, ambRefs);

      // Owner avatar (Habibi / Maskot Jangkar look): orange polo, spiky
      // hair, black sunglasses, BIG Kacaurus head like everyone else.
      const owner = makeCharacter({ name: "Habibi", shirt: 0xf26b1d, seed: 0, sunglasses: true, spikyHair: true });
      // Spawn on the plaza walking ring south of the fountain (the
      // old spawn was the exact plaza centre — inside the basin now),
      // facing the pancuran. Diagnostic `?ceo=dek` / `?ceo=plaza`
      // instead stands him on the Barelang deck / masjid plaza and
      // holds his routine there (verification screenshots); entering
      // Jelajah releases the hold. Default behaviour is unchanged.
      let ceoParam = "";
      try {
        ceoParam = new URLSearchParams(window.location.search).get("ceo") ?? "";
      } catch {
        ceoParam = "";
      }
      const ceoSpawn =
        ceoParam === "dek"
          ? { x: 68, z: 1.6 }
          : ceoParam === "plaza"
            ? { x: 104, z: -6 }
            : { x: -7, z: 12.3 };
      const diagHold = ceoParam === "dek" || ceoParam === "plaza";
      owner.group.position.set(ceoSpawn.x, groundY(ceoSpawn.x, ceoSpawn.z), ceoSpawn.z);
      owner.group.rotation.y = diagHold ? Math.PI / 2 : Math.PI;
      scene.add(owner.group);

      const selectRing = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.85, 32),
        new THREE.MeshBasicMaterial({ color: 0xf26b1d, transparent: true, opacity: 0.95, depthWrite: false }),
      );
      selectRing.rotation.x = -Math.PI / 2;
      selectRing.visible = false;
      selectRing.renderOrder = 3;
      scene.add(selectRing);

      // Interior point lights (office / Mess / musholla / tunnel / beacon):
      // collected once, tagged by their builder-given names, so their
      // glow can follow the day-night cycle with per-building behaviour
      // (Mess dims at sleep hours, musholla warms up at prayer times).
      const interiorLights: { light: THREE.PointLight; base: number; kind: string }[] = [];
      scene.traverse((o) => {
        if (o instanceof THREE.PointLight && o.distance > 0) {
          interiorLights.push({ light: o, base: o.intensity, kind: o.name });
        }
      });

      // Sea + cloud materials, recoloured every frame by the cycle.
      const seaObj = scene.getObjectByName("seaSurface");
      const seaMat = seaObj instanceof THREE.Mesh
        ? (seaObj.material as THREE.MeshStandardMaterial)
        : null;
      const cloudMats: THREE.MeshStandardMaterial[] = [];
      for (const cloud of ambRefs.clouds) {
        cloud.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            cloudMats.push(o.material as THREE.MeshStandardMaterial);
          }
        });
      }

      // Celestial bodies: soft-disc sprites for sun & moon (always face
      // the camera, ignore fog) and a star dome for the night. All cheap
      // single objects; visibility/opacity is driven by the cycle.
      const discTexture = (() => {
        const c = document.createElement("canvas");
        c.width = 128;
        c.height = 128;
        const g = c.getContext("2d");
        if (g) {
          const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
          grad.addColorStop(0, "rgba(255,255,255,1)");
          grad.addColorStop(0.55, "rgba(255,255,255,0.95)");
          grad.addColorStop(0.8, "rgba(255,255,255,0.35)");
          grad.addColorStop(1, "rgba(255,255,255,0)");
          g.fillStyle = grad;
          g.fillRect(0, 0, 128, 128);
        }
        return new THREE.CanvasTexture(c);
      })();
      const sunSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: discTexture, color: 0xffe9a8, transparent: true, fog: false, depthWrite: false }),
      );
      sunSprite.scale.setScalar(34);
      scene.add(sunSprite);
      const moonSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: discTexture, color: 0xdfe9f5, transparent: true, fog: false, depthWrite: false }),
      );
      moonSprite.scale.setScalar(19);
      scene.add(moonSprite);
      const starGeo = new THREE.BufferGeometry();
      {
        const pts: number[] = [];
        for (let i = 0; i < 380; i++) {
          // Deterministic pseudo-random dome (no Math.random: stable
          // star field across rebuilds).
          const a = ((i * 137.508) % 360) * (Math.PI / 180);
          const e = 0.12 + ((i * 53.77) % 100) / 100 * 1.25;
          const r = 225;
          pts.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
        }
        starGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      }
      const starMat = new THREE.PointsMaterial({
        color: 0xcfe0ff,
        size: 1.7,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0,
        fog: false,
        depthWrite: false,
      });
      const stars = new THREE.Points(starGeo, starMat);
      scene.add(stars);
      // Place the celestial bodies for the starting minute right away,
      // so even the synchronous first frame shows the correct sky.
      {
        const d0 = daylightAt(clockRef.current.minutes);
        sunSprite.position.set(d0.sunDir.x * 225, d0.sunDir.y * 225, d0.sunDir.z * 225);
        moonSprite.position.set(d0.moonDir.x * 225, d0.moonDir.y * 225, d0.moonDir.z * 225);
        (sunSprite.material as THREE.SpriteMaterial).opacity =
          THREE.MathUtils.clamp((d0.sunElev + 0.1) / 0.18, 0, 1);
        (moonSprite.material as THREE.SpriteMaterial).opacity =
          THREE.MathUtils.clamp((d0.moonElev + 0.08) / 0.16, 0, 1) * 0.95;
        starMat.opacity = THREE.MathUtils.clamp((0.02 - d0.sunElev) * 3, 0, 0.9);
      }

      const world = {
        scene,
        chars: new Map<number, CharState>(),
        owner,
        ownerPos: new THREE.Vector3(ceoSpawn.x, groundY(ceoSpawn.x, ceoSpawn.z), ceoSpawn.z),
        ownerY: groundY(ceoSpawn.x, ceoSpawn.z),
        diagHold,
        yaw: Math.PI,
        camD: 7.5,
        camH: 5.1,
        jumpY: 0,
        jumpVy: 0,
        drive: { kind: null as VehicleKind | null, angle: 0, speed: 0 },
        steerVis: 0,
        nearVehicle: null as VehicleKind | null,
        returnPoint: null as THREE.Vector3 | null,
        returning: false,
        routine: {
          key: "",
          label: "",
          spot: {
            pos: new THREE.Vector3(-7, 0, 12.3),
            facing: Math.PI,
            pose: "stand",
            floorY: 1.53,
          } as Spot,
          waypoints: [] as THREE.Vector3[],
          wanderAt: 0,
          lastX: -7,
          lastZ: 12.3,
          stillTime: 0,
          lieBlend: 0,
        },
        selectRing,
        interiorLights,
        seaMat,
        cloudMats,
        sunSprite,
        moonSprite,
        starMat,
        fps: 0,
        clockHands: {
          hour: scene.getObjectByName("clockHour") ?? null,
          minute: scene.getObjectByName("clockMinute") ?? null,
        },
      };
      worldRef.current = world;
      setReady(true);

      // Debug/verification hook: lets the audit probe (and the owner in a
      // console) read REAL positions — character, camera, orbit target —
      // so locomotion and panning can be proven by measured deltas.
      (window as unknown as { __office?: unknown }).__office = {
        getState: () => ({
          mode: propsRef.current.mode,
          driving: propsRef.current.driving,
          driveKind: world.drive.kind,
          nearVehicle: world.nearVehicle,
          owner: world.ownerPos.toArray(),
          ownerGroup: world.owner.group.position.toArray(),
          ownerGroundY: Math.round(groundY(world.ownerPos.x, world.ownerPos.z) * 100) / 100,
          ownerRoutine: world.routine.label,
          camera: camera.position.toArray(),
          target: controls.target.toArray(),
          keys: [...(propsRef.current.keysRef.current ?? [])],
          clock: clockRef.current.minutes,
          // Roof cutaway state per building (1 = solid, ~0.05 = faded) —
          // the measured proof for the "atap selalu terbuka" fix.
          roofs: Object.fromEntries(
            CUTAWAYS.map((c) => [c.id, Math.round(c.opacity * 100) / 100]),
          ),
          // Ambient fleet + ships: kind, angle, current speed — proof
          // the traffic actually circulates and keeps its spacing.
          fleet: vehRefs.ambient.map((v) => ({
            kind: v.kind,
            angle: Math.round(v.angle * 100) / 100,
            speed: Math.round(v.speed * 1000) / 1000,
            laneR: Math.round(v.laneR * 10) / 10,
            pos: [Math.round(v.group.position.x * 10) / 10, Math.round(v.group.position.z * 10) / 10],
          })),
          // MBG delivery truck: phase (keliling/menepi/antar/gabung),
          // lane radius and position — measured proof of the lunch stop.
          mbg: (() => {
            const m = vehRefs.ambient.find((v) => v.kind === "mbg");
            if (!m) return null;
            return {
              phase: m.mbgPhase ?? "keliling",
              angle: Math.round(m.angle * 1000) / 1000,
              laneR: Math.round(m.laneR * 100) / 100,
              speed: Math.round(m.speed * 1000) / 1000,
              pos: [
                Math.round(m.group.position.x * 10) / 10,
                Math.round(m.group.position.z * 10) / 10,
              ],
              stopAngle: MBG_STOP_ANGLE,
              bayR: MBG_BAY_R,
            };
          })(),
          // Fountain at the plaza centre: position, basin/walk radii,
          // live jet-stream + particle counts.
          fountain: {
            pos: [FOUNTAIN.x, FOUNTAIN.z],
            basinR: FOUNTAIN.basinR,
            walkR: FOUNTAIN.walkR,
            streams: ambRefs.fountain?.streams.length ?? 0,
            particles: ambRefs.fountain?.phases.length ?? 0,
          },
          ships: ambRefs.ships.map((s) => ({
            cx: s.cx,
            rx: s.rx,
            rz: s.rz,
            angle: Math.round(s.angle * 100) / 100,
            pos: [Math.round(s.group.position.x * 10) / 10, Math.round(s.group.position.z * 10) / 10],
          })),
          // Barelang Bridge + second island landmarks: geometry truth
          // for verification (both main pylons, deck height mid-span,
          // masjid/welcome positions, CEO on the deck or not).
          barelang: {
            pylons: BRIDGE.pylonXs.map((px) => [px, BRIDGE.z]),
            pylonCount: BRIDGE.pylonXs.length,
            deckYMidSpan: bridgeDeckY(72),
            isle2: [ISLE2.x, ISLE2.z, ISLE2.r],
            masjid: [MASJID.x, MASJID.z],
            welcomeHill: [WELCOME_HILL.x, WELCOME_HILL.z],
            ownerOnDeck:
              world.ownerPos.x > 44 && world.ownerPos.x < 100 && Math.abs(world.ownerPos.z) <= 3.45,
            ownerWalkable: walkableGround(world.ownerPos.x, world.ownerPos.z),
          },
          car: vehRefs.driveCar ? vehRefs.driveCar.position.toArray() : null,
          moto: vehRefs.moto ? vehRefs.moto.position.toArray() : null,
          // Rider/wheel diagnostics for the moto fix: the CEO must be
          // VISIBLE and seated on the vehicle while driving, and the
          // wheel spin/steer values must move with speed and input.
          ownerVisible: world.owner.group.visible,
          ownerGroupY: Math.round(world.owner.group.position.y * 100) / 100,
          steerVis: Math.round(world.steerVis * 100) / 100,
          motoWheels: (() => {
            const w = vehRefs.moto?.userData.wheels as
              | { spin: THREE.Group[]; steer: THREE.Group[] }
              | undefined;
            if (!w) return null;
            return {
              spin: w.spin.map((g) => Math.round(g.rotation.x * 100) / 100),
              steer: w.steer.map((g) => Math.round(g.rotation.y * 100) / 100),
            };
          })(),
          carWheels: (() => {
            const w = vehRefs.driveCar?.userData.wheels as
              | { spin: THREE.Group[]; steer: THREE.Group[] }
              | undefined;
            if (!w) return null;
            return {
              spin: w.spin.map((g) => Math.round(g.rotation.x * 100) / 100),
              steer: w.steer.map((g) => Math.round(g.rotation.y * 100) / 100),
            };
          })(),
          // Measured ground-truth samples for the grounding fix.
          groundSamples: {
            plaza: groundY(-7, 9),
            officeFloor: groundY(-13, -4),
            messFloor: groundY(14, -8),
            mushollaFloor: groundY(-19, 15.5),
            parkingSlab: groundY(12, 13),
            roadTunnel: groundY(0, -30),
            grass: groundY(0, 0),
            bridgeDeck: groundY(72, 0),
            bridgeSidewalk: groundY(72, 3.1),
            masjidPlaza: groundY(104, -6),
            masjidFloor: groundY(114, -9.5),
            welcomeSlope: groundY(102.8, 11),
          },
          // Live CEO-home route from the masjid plaza, proving the
          // return trip walks the bridge deck sidewalk, not the sea.
          sampleRouteBarelang: routeTo(new THREE.Vector3(104, 0, -6), new THREE.Vector3(-19.8, 0, -5.65)).map(
            (v) => [Math.round(v.x * 10) / 10, Math.round(v.z * 10) / 10],
          ),
          // A live kantor -> musholla route, proving trips are waypointed
          // through both doors and the footpath hubs (never a straight
          // line through the walls).
          sampleRoute: routeTo(new THREE.Vector3(-19.8, 0, -5.65), new THREE.Vector3(-17.05, 0, 15.7)).map(
            (v) => [Math.round(v.x * 10) / 10, Math.round(v.z * 10) / 10],
          ),
          // Sleep pose proof: lieBlend 1 + rotX ~-1.45 = lying flat
          // in bed; 0 = standing. The cat's live position proves it
          // stays on its route (never inside a wall volume).
          ownerLieBlend: Math.round(world.routine.lieBlend * 100) / 100,
          ownerRotX: Math.round(world.owner.group.rotation.x * 100) / 100,
          cat: ambRefs.cat
            ? [
                Math.round(ambRefs.cat.position.x * 10) / 10,
                Math.round(ambRefs.cat.position.y * 100) / 100,
                Math.round(ambRefs.cat.position.z * 10) / 10,
              ]
            : null,
          chars: [...world.chars.values()].map((c) => ({
            id: c.data.id,
            name: c.data.name,
            pos: [Math.round(c.rig.group.position.x * 10) / 10, Math.round(c.rig.group.position.z * 10) / 10],
            y: Math.round(c.rig.group.position.y * 100) / 100,
            activity: c.activityLabel,
            atSpot: c.atSpot,
            lieBlend: Math.round(c.lieBlend * 100) / 100,
            rotX: Math.round(c.rig.group.rotation.x * 100) / 100,
            toSpot: Math.round(Math.hypot(c.spot.pos.x - c.rig.group.position.x, c.spot.pos.z - c.rig.group.position.z) * 100) / 100,
            spot: [Math.round(c.spot.pos.x * 10) / 10, Math.round(c.spot.pos.z * 10) / 10],
            approach: c.spot.approach
              ? [Math.round(c.spot.approach.x * 10) / 10, Math.round(c.spot.approach.z * 10) / 10]
              : null,
            stroll: c.strollPhase,
            wp: c.waypoints.map((v) => [Math.round(v.x * 10) / 10, Math.round(v.z * 10) / 10]),
          })),
        }),
        // Jump the simulated clock to any minute of day — the test
        // channel for the day-night lighting (see also the ?jam=HH:MM
        // URL parameter and the "office-clock-set" window event).
        setClock: (mins: number) => {
          clockRef.current.minutes = ((mins % 1440) + 1440) % 1440;
        },
        // Live daylight state for the current simulated minute, exactly
        // as the animate loop applies it — lighting claims are checked
        // against these numbers, not against the keyframe table alone.
        getLighting: () => {
          const d = daylightAt(clockRef.current.minutes);
          const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
          return {
            minutes: Math.round(clockRef.current.minutes),
            phase: d.phase,
            sky: hex(d.sky),
            sea: hex(d.sea),
            dirColor: hex(d.lightColor),
            dirIntensity: Math.round(d.lightIntensity * 100) / 100,
            lamp: Math.round(d.lamp * 100) / 100,
            sunElev: Math.round(d.sunElev * 100) / 100,
            moonElev: Math.round(d.moonElev * 100) / 100,
            lightSource: d.lightSource,
            moonBlend: Math.round(d.moonBlend * 100) / 100,
            sunPos: sun.position.toArray().map((v) => Math.round(v * 10) / 10),
            fps: world.fps,
            shadowAutoUpdate: renderer.shadowMap.autoUpdate,
          };
        },
        // Position the orbit camera for close-up verification shots.
        setView: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => {
          camera.position.set(x, y, z);
          controls.target.set(tx, ty, tz);
          controls.autoRotate = false;
          controls.update();
        },
        // Stand the CEO at a point for verification shots (e.g. on the
        // Barelang deck); holds his routine there like ?ceo=dek until
        // Jelajah takes control.
        teleportOwner: (x: number, z: number) => {
          world.ownerPos.set(x, groundY(x, z), z);
          world.ownerY = groundY(x, z);
          world.owner.group.position.set(x, world.ownerY, z);
          world.diagHold = x > 56;
          world.routine.waypoints = [];
          world.returning = false;
        },
        // Scene-graph census near a point: every mesh/sprite whose
        // world position lands within r of (x, y, z), with geometry,
        // colour and parent chain — used to identify stray/floating
        // props (e.g. the pale oval the owner spotted beside the
        // musholla) from the real scene instead of guessing.
        dumpNear: (x: number, y: number, z: number, r: number) => {
          const out: {
            kind: string;
            geo: string;
            color: string;
            pos: number[];
            parent: string;
            grandparent: string;
          }[] = [];
          const v = new THREE.Vector3();
          const target = new THREE.Vector3(x, y, z);
          scene.traverse((o) => {
            if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
              o.getWorldPosition(v);
              if (v.distanceTo(target) < r) {
                const mesh = o as THREE.Mesh;
                const m = mesh.material as THREE.MeshStandardMaterial | undefined;
                out.push({
                  kind: o instanceof THREE.Sprite ? "sprite" : "mesh",
                  geo: mesh.geometry?.type ?? o.type,
                  color: m?.color ? `#${m.color.getHexString()}` : "?",
                  pos: [
                    Math.round(v.x * 100) / 100,
                    Math.round(v.y * 100) / 100,
                    Math.round(v.z * 100) / 100,
                  ],
                  parent: o.parent?.name || o.parent?.type || "?",
                  grandparent: o.parent?.parent?.name || o.parent?.parent?.type || "?",
                });
              }
            }
          });
          return out;
        },
      };

      // Jelajah drag-look: dragging on the canvas swings the follow camera
      // around the character (and tilts it) WITHOUT touching movement;
      // the wheel zooms the follow distance. OrbitControls is disabled in
      // jelajah, so these listeners own the pointer there.
      let lookDrag: { x: number; y: number } | null = null;
      const onLookDown = (e: PointerEvent) => {
        lookDrag = { x: e.clientX, y: e.clientY };
      };
      const onLookMove = (e: PointerEvent) => {
        if (!lookDrag || propsRef.current.mode !== "jelajah" || propsRef.current.driving) return;
        const dx = e.clientX - lookDrag.x;
        const dy = e.clientY - lookDrag.y;
        lookDrag = { x: e.clientX, y: e.clientY };
        world.yaw -= dx * 0.0052;
        world.camH = THREE.MathUtils.clamp(world.camH + dy * 0.03, 2.6, 9.5);
      };
      const onLookUp = () => { lookDrag = null; };
      const onWheel = (e: WheelEvent) => {
        if (propsRef.current.mode !== "jelajah") return;
        world.camD = THREE.MathUtils.clamp(world.camD + Math.sign(e.deltaY) * 0.9, 4, 13);
      };
      renderer.domElement.addEventListener("pointerdown", onLookDown);
      renderer.domElement.addEventListener("pointermove", onLookMove);
      window.addEventListener("pointerup", onLookUp);
      renderer.domElement.addEventListener("wheel", onWheel, { passive: true });

      // Camera focus tween state. `nonce` starts at -1 so the first
      // orbit frame tweens from the default camera to the initial
      // zone view (Pulau) — EXCEPT with `?kamera=mbg`, where the
      // diagnostic close-up framing above is applied AFTER that
      // default setup and must survive: seeding nonce with the
      // current focusNonce marks the initial zone as already
      // consumed, so no tween overrides the MBG framing. It then
      // holds until the user drags or presses a zone button (which
      // bumps focusNonce and tweens normally). autoRotate is also
      // already off for diagCam above.
      const desired = {
        pos: diagCam ? camera.position.clone() : new THREE.Vector3(45, 38, 55),
        tgt: diagCam ? controls.target.clone() : new THREE.Vector3(0, 1, 2),
        active: false,
        nonce: diagCam ? propsRef.current.focusNonce : -1,
      };
      let prevDriving = false;
      let prevMode: CameraMode = "orbit";

      const vehicleGroup = (kind: VehicleKind) => (kind === "moto" ? vehRefs.moto : vehRefs.driveCar);

      /** Send a drivable vehicle back to its parking bay, neatly parked. */
      const parkVehicleHome = (kind: VehicleKind) => {
        const veh = vehicleGroup(kind);
        if (!veh) return;
        const home = kind === "moto" ? MOTO_HOME : CAR_HOME;
        veh.position.set(home.x, groundY(home.x, home.z) + 0.02, home.z);
        veh.rotation.set(0, home.ry, 0);
        const wu = veh.userData.wheels as WheelSet | undefined;
        if (wu) for (const piv of wu.steer) piv.rotation.y = 0;
      };

      type WheelSet = { spin: THREE.Group[]; steer: THREE.Group[]; radius: number };

      /** Standing pose again after stepping off a vehicle. */
      const resetOwnerPose = () => {
        const o = world.owner;
        o.group.rotation.x = 0;
        o.group.rotation.z = 0;
        o.label.visible = true;
        o.legL.rotation.set(0, 0, 0);
        o.legR.rotation.set(0, 0, 0);
        o.armL.rotation.set(0, 0, 0);
        o.armR.rotation.set(0, 0, 0);
      };

      /**
       * The CEO's daily routine while the owner watches in Orbit mode:
       * same clock-driven activities as the team (work, prayer, lunch,
       * rest, sleep), routed through doors and footpaths, feet on the
       * real ground height. After leaving Jelajah he first walks back
       * to the exact spot where the owner took control (returning).
       */
      const stepOwnerRoutine = (dt: number, t: number, minutes: number) => {
        const g = world.owner.group;
        g.visible = true;
        const rt = world.routine;
        // Diagnostic hold (?ceo=dek/plaza): stand on the landmark until
        // the owner takes control in Jelajah.
        if (world.diagHold) {
          rt.label = world.ownerPos.x > 90 ? "Di Masjid Sultan Mahmud Riayat Syah" : "Di Jembatan Barelang";
          world.ownerY = groundY(world.ownerPos.x, world.ownerPos.z);
          g.position.set(world.ownerPos.x, world.ownerY, world.ownerPos.z);
          world.owner.armL.rotation.x = Math.sin(t * 1.6) * 0.07;
          world.owner.armR.rotation.x = -Math.sin(t * 1.6) * 0.07;
          return;
        }
        const sched = activityFor(OWNER_EMP, minutes);
        const head = rt.waypoints[0];
        if (head && Math.hypot(world.ownerPos.x - head.x, world.ownerPos.z - head.z) < 0.35) {
          rt.waypoints.shift();
        }
        if (world.returning && world.returnPoint) {
          const dRet = Math.hypot(world.ownerPos.x - world.returnPoint.x, world.ownerPos.z - world.returnPoint.z);
          if (rt.waypoints.length === 0 && dRet < 0.45) {
            world.returning = false;
            world.returnPoint = null;
            rt.key = "";
          }
        }
        if (!world.returning && sched.key !== rt.key) {
          // Waking up: start from the lying anchor where the body
          // actually is, not the bed centre ownerPos rested near —
          // otherwise the CEO teleports north and stands up instantly.
          if (rt.spot.pose === "lie" && rt.lieBlend > 0.3) {
            world.ownerPos.x = rt.spot.pos.x;
            world.ownerPos.z = rt.spot.pos.z + LIE_Z_OFF;
          }
          const exit = rt.key === "" ? [] : exitChain(rt.spot, world.ownerPos);
          rt.key = sched.key;
          rt.stillTime = 0;
          rt.spot = sched.key === "bekerja" ? OWNER_WORK_SPOT : activitySpot(OWNER_EMP, sched.key, 6);
          rt.waypoints = [...exit, ...routeToSpot(world.ownerPos, rt.spot)];
          const h2 = rt.waypoints[0];
          if (h2 && Math.hypot(world.ownerPos.x - h2.x, world.ownerPos.z - h2.z) < 0.35) {
            rt.waypoints.shift();
          }
        }
        const target = rt.waypoints[0] ?? (world.returning ? world.returnPoint : null) ?? rt.spot.pos;
        const dist = Math.hypot(target.x - world.ownerPos.x, target.z - world.ownerPos.z);
        const lieDesired =
          !world.returning &&
          rt.spot.pose === "lie" &&
          rt.waypoints.length === 0 &&
          dist < 0.35;
        const moving = dist > 0.25 && !lieDesired;
        rt.label = world.returning
          ? "Kembali ke posisi awal"
          : moving
            ? `Berjalan (${sched.label})`
            : sched.label;
        const gy = groundY(world.ownerPos.x, world.ownerPos.z);
        world.ownerY += (gy - world.ownerY) * Math.min(1, dt * 9);
        if (moving) {
          const dirV = target.clone().sub(world.ownerPos).setY(0).normalize();
          const step = Math.min(dist, dt * 2.2);
          const px0 = world.ownerPos.x;
          const pz0 = world.ownerPos.z;
          let nx = px0 + dirV.x * step;
          let nz = pz0 + dirV.z * step;
          [nx, nz] = resolveWalls(px0, pz0, nx, nz);
          [nx, nz] = resolveObstacles(nx, nz, 0.28);
          if (hillBlocked(nx, nz)) {
            nx = px0;
            nz = pz0;
          }
          world.ownerPos.x = nx;
          world.ownerPos.z = nz;
          g.rotation.x = 0;
          world.owner.label.visible = true;
          g.position.set(nx, world.ownerY, nz);
          const want = Math.atan2(dirV.x, dirV.z);
          g.rotation.y += ((((want - g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 10);
          const swing = Math.sin(t * 9) * 0.55;
          world.owner.armL.rotation.x = swing;
          world.owner.armR.rotation.x = -swing;
          world.owner.legL.rotation.x = -swing * 0.8;
          world.owner.legR.rotation.x = swing * 0.8;
        } else {
          g.rotation.x = 0;
          world.owner.label.visible = true;
          const sit = !world.returning && rt.spot.pose === "sit";
          g.position.set(world.ownerPos.x, world.ownerY - (sit ? 0.34 : 0), world.ownerPos.z);
          if (sit) {
            world.owner.legL.rotation.x = -1.35;
            world.owner.legR.rotation.x = -1.35;
            world.owner.armL.rotation.x = -0.8 + Math.sin(t * 2.2) * 0.06;
            world.owner.armR.rotation.x = -0.8 + Math.cos(t * 2.6) * 0.06;
          } else {
            world.owner.legL.rotation.x *= 0.8;
            world.owner.legR.rotation.x *= 0.8;
            world.owner.armL.rotation.x = Math.sin(t * 1.6) * 0.07;
            world.owner.armR.rotation.x = -Math.sin(t * 1.6) * 0.07;
          }
          if (!world.returning) {
            const want = rt.spot.facing;
            g.rotation.y += ((((want - g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 6);
          }
        }
        // Sleep pose blend (same discipline as the team): ease onto
        // the lying anchor in bed 8, ease back upright while stepping
        // into the aisle on waking — never a snap, never standing
        // asleep on the mattress.
        rt.lieBlend += THREE.MathUtils.clamp(
          (lieDesired ? 1 : 0) - rt.lieBlend,
          -dt / 0.85,
          dt / 0.85,
        );
        if (rt.lieBlend > 0.001) {
          if (lieDesired) {
            const k = 1 - Math.exp(-dt * 3.2);
            g.position.x += (rt.spot.pos.x - g.position.x) * k;
            g.position.z += (rt.spot.pos.z + LIE_Z_OFF - g.position.z) * k;
            g.rotation.y +=
              ((((0 - g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) *
              Math.min(1, dt * 4);
          }
          g.position.y = Math.max(
            g.position.y,
            1.72 + (LIE_Y - 1.72) * rt.lieBlend,
          );
          g.rotation.x = LIE_ROT_X * rt.lieBlend;
          const relax = 1 - rt.lieBlend * 0.9;
          world.owner.armL.rotation.x *= relax;
          world.owner.armR.rotation.x *= relax;
          world.owner.legL.rotation.x *= relax;
          world.owner.legR.rotation.x *= relax;
          world.owner.label.visible = rt.lieBlend < 0.5;
        } else if (rt.spot.pose === "lie" && !lieDesired) {
          // Final step up onto the mattress.
          const toBed = Math.hypot(rt.spot.pos.x - g.position.x, rt.spot.pos.z - g.position.z);
          if (toBed < 1.45) {
            g.position.y = Math.max(g.position.y, 1.72 + 0.45 * (1 - toBed / 1.45));
          }
        }
        // Stall recovery (same rule as the team): a waypoint the CEO
        // cannot reach is skipped after a few seconds of no movement,
        // never pushed against for the whole activity window.
        const ownerMoved = Math.hypot(world.ownerPos.x - rt.lastX, world.ownerPos.z - rt.lastZ);
        rt.lastX = world.ownerPos.x;
        rt.lastZ = world.ownerPos.z;
        if (moving && ownerMoved < dt * 0.1) {
          rt.stillTime += dt;
        } else {
          rt.stillTime = 0;
        }
        if (rt.stillTime > 3.5) {
          rt.stillTime = 0;
          if (rt.waypoints.length > 0) {
            rt.waypoints.shift();
          } else if (world.returning) {
            world.returning = false;
            world.returnPoint = null;
            rt.key = "";
          }
        }
        world.ownerPos.y = world.ownerY;
      };

      // Raycast selection (tap, not drag).
      const raycaster = new THREE.Raycaster();
      let downAt: { x: number; y: number } | null = null;
      const onDown = (e: PointerEvent) => { downAt = { x: e.clientX, y: e.clientY }; };
      const onUp = (e: PointerEvent) => {
        if (!downAt) return;
        const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
        downAt = null;
        if (moved > 7 || propsRef.current.mode !== "orbit") return;
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        raycaster.setFromCamera(ndc, camera);
        const groups = [...world.chars.values()].map((c) => c.rig.group);
        const hits = raycaster.intersectObjects(groups, true);
        const first = hits[0];
        if (first) {
          let obj: THREE.Object3D | null = first.object;
          while (obj && typeof obj.userData.eid !== "number") obj = obj.parent;
          if (obj && typeof obj.userData.eid === "number") {
            propsRef.current.onSelectEmployee(obj.userData.eid);
          }
        }
      };
      renderer.domElement.addEventListener("pointerdown", onDown);
      renderer.domElement.addEventListener("pointerup", onUp);

      // Keyboard panning for Orbit mode: App dispatches "office-pan"
      // when the owner presses arrow keys outside Jelajah. Camera and
      // target shift together along the camera's ground-plane axes —
      // exactly what a right-drag pan does, at keyboard speed.
      const onPanEvent = (e: Event) => {
        const d = (e as CustomEvent<{ dx: number; dz: number }>).detail;
        if (!d) return;
        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        if (fwd.lengthSq() < 0.001) return;
        fwd.normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const shift = right.multiplyScalar(d.dx).add(fwd.multiplyScalar(d.dz));
        controls.target.add(shift);
        camera.position.add(shift);
        desired.active = false;
      };
      window.addEventListener("office-pan", onPanEvent);

      const resize = () => {
        const w = mount.clientWidth || 1;
        const h = mount.clientHeight || 1;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(mount);

      const clock = new THREE.Timer();
      let debugTimer = 0;
      let lastDebugText = "";
      let frameAcc = 0;
      let fpsFrames = 0;
      let fpsLastT = 0;
      let lastPhase = "";
      let catIdx = 0;
      let catPauseUntil = 0;
      let catBlockedTime = 0;
      let catCurl = 0;
      // Sim-day tracking for the MBG truck's once-a-day lunch delivery.
      let simDay = 0;
      let prevClockMin = clockRef.current.minutes;

      const animate = () => {
        if (disposed) return;
        raf = requestAnimationFrame(animate);
        try {
          // three r187 Timer is NOT the old Clock: getDelta()/getElapsed()
          // only return values computed by update(). Without this call dt
          // stays 0 forever, the frame cap below returns early on every
          // frame, and renderer.render is never reached — the canvas stays
          // blank sky-blue (the "kok blank?" bug).
          clock.update();
          let dt = Math.min(clock.getDelta(), 0.05);
          // Frame cap ~30fps: this scene is heavy, and an uncapped loop
          // saturates the main thread (taps/keys then feel dead, which is
          // exactly what the owner reported). Skipped time is accumulated
          // into dt, so game speed is unchanged — only the render rate is.
          frameAcc += dt;
          if (frameAcc < 1 / 30) return;
          dt = frameAcc;
          frameAcc = 0;
          // NOTE: no periodic shadow refresh here anymore — the shadow
          // map re-renders with EVERY frame (autoUpdate), so shadows
          // glide with their owners instead of stepping every 0.4s.
          const t = clock.getElapsed();
          const p = propsRef.current;
          // Rolling fps meter (for the STATUS3D diagnostic line).
          fpsFrames += 1;
          if (t - fpsLastT >= 1) {
            world.fps = Math.round((fpsFrames / Math.max(0.001, t - fpsLastT)) * 10) / 10;
            fpsFrames = 0;
            fpsLastT = t;
          }

          // --- simulation clock ---
          const ck = clockRef.current;
          ck.minutes = (ck.minutes + dt * speedRef.current) % (24 * 60);
          const hh = Math.floor(ck.minutes / 60);
          const mm = Math.floor(ck.minutes % 60);
          const label = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
          if (label !== ck.lastSent) {
            ck.lastSent = label;
            p.onClock(label);
          }
          if (world.clockHands.hour) {
            world.clockHands.hour.rotation.z = -((hh % 12) + mm / 60) * (Math.PI / 6);
          }
          if (world.clockHands.minute) {
            world.clockHands.minute.rotation.z = -(mm / 60) * Math.PI * 2;
          }
          // --- day-night lighting: every channel interpolates
          // continuously with the simulated minute (see daylight.ts) ---
          const dl = daylightAt(ck.minutes);
          lastPhase = dl.phase;
          (scene.background as THREE.Color).set(dl.sky);
          if (scene.fog instanceof THREE.Fog) {
            scene.fog.color.set(dl.sky);
            scene.fog.near = dl.fogNear;
            scene.fog.far = dl.fogFar;
          }
          renderer.toneMappingExposure = dl.exposure;
          hemi.color.set(dl.hemiSky);
          hemi.groundColor.set(dl.hemiGround);
          hemi.intensity = dl.hemiIntensity;
          // Directional light = sun by day, moon by night, crossfaded
          // at dusk/dawn (daylightAt blends direction, colour and
          // intensity). Its position is set EVERY frame, so shadow
          // direction and length sweep smoothly with the hour.
          sun.position.set(32 + dl.lightDir.x * 130, Math.max(dl.lightDir.y, 0.03) * 130, dl.lightDir.z * 130);
          sun.color.set(dl.lightColor);
          sun.intensity = dl.lightIntensity;
          // Sea + clouds follow the sky.
          if (world.seaMat) {
            world.seaMat.color.set(dl.sea);
            world.seaMat.roughness = 0.3 + dl.lamp * 0.25;
          }
          for (const cm of world.cloudMats) {
            cm.color.set(dl.cloud);
            cm.opacity = dl.cloudOpacity;
          }
          // Sun / moon discs + stars.
          world.sunSprite.position.set(dl.sunDir.x * 225, dl.sunDir.y * 225, dl.sunDir.z * 225);
          const sunMat = world.sunSprite.material as THREE.SpriteMaterial;
          sunMat.opacity = THREE.MathUtils.clamp((dl.sunElev + 0.1) / 0.18, 0, 1);
          sunMat.color.set(dl.sunElev < 0.25 ? 0xff9a3d : 0xffe9a8);
          world.moonSprite.position.set(dl.moonDir.x * 225, dl.moonDir.y * 225, dl.moonDir.z * 225);
          const moonMat = world.moonSprite.material as THREE.SpriteMaterial;
          moonMat.opacity = THREE.MathUtils.clamp((dl.moonElev + 0.08) / 0.16, 0, 1) * 0.95;
          world.starMat.opacity = THREE.MathUtils.clamp((0.02 - dl.sunElev) * 3, 0, 0.9);
          // Artificial light: one lamp level drives every emissive
          // channel, so lamps come up gradually as the sky darkens.
          const lamp = dl.lamp;
          LAMP_BULB_MAT.emissiveIntensity = 0.05 + lamp * 2.8;
          LAMP_POOL_MAT.opacity = lamp * 0.34;
          HEADLIGHT_MAT.emissiveIntensity = 0.1 + lamp * 2.6;
          TAILLIGHT_MAT.emissiveIntensity = 0.1 + lamp * 2.8;
          NAV_WHITE_MAT.emissiveIntensity = 0.08 + lamp * 3;
          NAV_RED_MAT.emissiveIntensity = 0.08 + lamp * 3;
          NAV_GREEN_MAT.emissiveIntensity = 0.08 + lamp * 3;
          SHIP_WINDOW_MAT.emissiveIntensity = 0.05 + lamp * 1.8;
          // Fountain: blue water glow + light pool come up after dark.
          FOUNTAIN_WATER_MAT.emissiveIntensity = 0.12 + lamp * 0.85;
          FOUNTAIN_POOL_MAT.opacity = lamp * 0.3;
          // Mess interior dims once the team sleeps (21:30-05:00) so
          // sleeping employees read as resting, not lit for work; the
          // musholla glows warmer during prayer windows.
          const sleepDim = ck.minutes >= 21 * 60 + 30 || ck.minutes < 5 * 60 ? 0.35 : 1;
          const prayerBoost = prayerAt(ck.minutes) ? 1.3 : 1;
          for (const g of GLOW_MATS) {
            if (g.kind === "mess") g.mat.emissiveIntensity = (0.3 + lamp * 1.9) * sleepDim;
            else if (g.kind === "musholla") g.mat.emissiveIntensity = (0.3 + lamp * 1.9) * prayerBoost;
            else if (g.kind === "tunnel") g.mat.emissiveIntensity = 1.1 + lamp * 1.3;
            else if (g.kind === "beacon") g.mat.emissiveIntensity = 0.12 + lamp * 2.6;
            else if (g.kind === "sign") g.mat.emissiveIntensity = 0.55 + lamp * 2.2;
            else g.mat.emissiveIntensity = 0.3 + lamp * 1.9;
          }
          // Interior point lights: brighter relative to the world after
          // dark, dimmer at noon, with the same per-building behaviour.
          const lampLevel = 0.25 + lamp * 1.0;
          for (const e of world.interiorLights) {
            let f = lampLevel;
            if (e.kind === "lampMess") f *= sleepDim;
            if (e.kind === "lampMusholla") f *= prayerBoost;
            e.light.intensity = e.base * f;
          }

          // --- ambient animation ---
          animated.boats.forEach((b, i) => {
            b.position.y = -0.25 + Math.sin(t * 0.9 + i * 2) * 0.09;
            b.rotation.z = Math.sin(t * 0.7 + i) * 0.045;
          });
          if (animated.buoy) animated.buoy.position.y = -0.3 + Math.sin(t * 1.2) * 0.1;
          animated.foam.forEach((f, i) => {
            const s = 1 + Math.sin(t * 0.8 + i * 1.4) * 0.012;
            f.scale.set(s, s, 1);
          });
          if (ambRefs.fountain) {
            const f = ambRefs.fountain;
            // Particles ride the jet arcs (quadratic bezier per stream).
            const pos = f.points.geometry.getAttribute("position") as THREE.BufferAttribute;
            for (let i = 0; i < f.phases.length; i++) {
              f.phases[i] = ((f.phases[i] ?? 0) + dt * 1.15) % 1;
              const u = f.phases[i] ?? 0;
              const st = f.streams[f.streamOf[i] ?? 0] ?? f.streams[0]!;
              const w0 = (1 - u) * (1 - u);
              const w1 = 2 * (1 - u) * u;
              const w2 = u * u;
              const j = f.jitter[i] ?? 0;
              pos.setXYZ(
                i,
                st.start.x * w0 + st.ctrl.x * w1 + st.end.x * w2 + j,
                st.start.y * w0 + st.ctrl.y * w1 + st.end.y * w2,
                st.start.z * w0 + st.ctrl.z * w1 + st.end.z * w2 + j,
              );
            }
            pos.needsUpdate = true;
            // Ripple rings expand across the basin water and fade.
            f.ripples.forEach((ripple, i) => {
              const u = (t * 0.32 + i / 3) % 1;
              const sc = 0.55 + u * 1.35;
              ripple.scale.set(sc, sc, 1);
              (ripple.material as THREE.MeshBasicMaterial).opacity = 0.42 * (1 - u);
            });
            // Foam splashes pulse where the jets land; water shimmers.
            const foamScale = 1 + Math.sin(t * 5.2) * 0.14;
            for (const splash of f.foam) splash.scale.set(foamScale, foamScale, 1);
            FOUNTAIN_WATER_MAT.opacity = 0.8 + Math.sin(t * 2.2) * 0.05;
            FOUNTAIN_JET_MAT.opacity = 0.46 + Math.sin(t * 3.1) * 0.07 + lamp * 0.2;
          }
          if (ambRefs.swing) ambRefs.swing.rotation.z = Math.sin(t * 0.85) * 0.13;
          if (ambRefs.flame) {
            const fs = 1 + Math.sin(t * 11) * 0.16 + Math.sin(t * 23) * 0.07;
            ambRefs.flame.scale.set(fs, 1 + Math.sin(t * 9) * 0.2, fs);
          }
          for (const gull of ambRefs.gulls) {
            const u = gull.userData;
            const a = t * u.speed + u.phase;
            gull.position.set(Math.cos(a) * u.r, u.h + Math.sin(t * 0.9 + u.phase) * 0.7, Math.sin(a) * u.r);
            gull.rotation.y = -a;
            const flap = Math.sin(t * 9 + u.phase) * 0.55;
            const wl = gull.getObjectByName("wingL");
            const wr = gull.getObjectByName("wingR");
            if (wl) wl.rotation.x = 0; // wings flap around z in local space below
            if (wl) wl.rotation.z = flap;
            if (wr) wr.rotation.z = flap;
          }
          for (const cloud of ambRefs.clouds) {
            cloud.position.x += dt * 0.5;
            if (cloud.position.x > 130) cloud.position.x = -130;
          }
          if (ambRefs.cat) {
            // The cat walks CAT_ROUTE (paths/plaza/garden, into the
            // Mess only through its open door and back out) with the
            // same wall/obstacle collision as the employees — it used
            // to steer straight through buildings. At pause points it
            // sits/curls in the shade; if something ever blocks it for
            // >1.5s it skips to the next route point instead of
            // pushing at a wall or circling in a corner.
            const cat = ambRefs.cat;
            const target = CAT_ROUTE[catIdx] ?? CAT_ROUTE[0]!;
            const dist = Math.hypot(target.x - cat.position.x, target.z - cat.position.z);
            const pausing = t < catPauseUntil;
            if (pausing) {
              catCurl = Math.min(1, catCurl + dt / 0.8);
            } else {
              catCurl = Math.max(0, catCurl - dt / 0.5);
              if (dist < 0.3) {
                catBlockedTime = 0;
                if (target.pause > 0) {
                  catPauseUntil = t + target.pause;
                }
                catIdx = (catIdx + 1) % CAT_ROUTE.length;
              } else {
                const step = stepCat(cat.position.x, cat.position.z, target.x, target.z, dt);
                cat.position.x = step.x;
                cat.position.z = step.z;
                const want = Math.atan2(target.x - step.x, target.z - step.z);
                cat.rotation.y +=
                  ((((want - cat.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) *
                  Math.min(1, dt * 8);
                if (step.intended > 0 && step.moved < step.intended * 0.3) {
                  catBlockedTime += dt;
                  if (catBlockedTime > 1.5) {
                    catBlockedTime = 0;
                    catIdx = (catIdx + 1) % CAT_ROUTE.length;
                  }
                } else {
                  catBlockedTime = 0;
                }
              }
            }
            // Feet on the real surface (Mess floor, plaza, path, grass).
            const bob = pausing ? 0 : Math.abs(Math.sin(t * 10)) * 0.04;
            cat.position.y = groundY(cat.position.x, cat.position.z) + 0.02 + bob;
            cat.scale.set(1, 1 - catCurl * 0.28, 1 - catCurl * 0.12);
            const tail = cat.getObjectByName("tail");
            if (tail) tail.rotation.y = Math.sin(t * 2.4) * (0.35 - catCurl * 0.2);
          }
          // --- ambient ring-road fleet: cars, motorbikes, truck, MBG ---
          // All travel the same direction on the r=38 circle (through
          // the hill tunnel — the ring's y stays 1.52 inside the tunnel
          // corridor). Each vehicle eases toward its own cruising speed
          // but follows the vehicle ahead (bumper gap from real lengths),
          // queues behind the owner's driven vehicle when that is on the
          // ring, and stops to give way to anyone ON the road: the CEO
          // crossing a zebra on foot, or an employee mid-crossing.
          // The MBG truck additionally pulls into its delivery bay by
          // the Mess around lunch (menepi -> antar -> gabung); while it
          // is fully clear of the lane (laneR < 35.6) the fleet ignores
          // it and passes, so the ring never locks behind a delivery.
          {
            const fleet = vehRefs.ambient;
            const TAU = Math.PI * 2;
            // Sim-day counter for the once-a-day MBG delivery. A jump
            // back before the seek window re-arms today's delivery.
            if (ck.minutes < prevClockMin - 60) {
              if (prevClockMin > 23 * 60) simDay += 1;
              else {
                const m = fleet.find((v) => v.kind === "mbg");
                if (m && m.mbgPhase === "keliling") m.mbgDeliveredDay = -1;
              }
            }
            prevClockMin = ck.minutes;
            const drivenVeh = world.drive.kind
              ? world.drive.kind === "moto"
                ? vehRefs.moto
                : vehRefs.driveCar
              : null;
            const drivenOnRing =
              drivenVeh &&
              Math.abs(Math.hypot(drivenVeh.position.x, drivenVeh.position.z) - ROAD_R) < 4.5
                ? drivenVeh
                : null;
            for (const v of fleet) {
              let target = v.cruise;
              let laneTarget = ROAD_R;
              // --- MBG delivery state machine ---
              if (v.kind === "mbg") {
                let dStop = (MBG_STOP_ANGLE - v.angle) % TAU;
                if (dStop < 0) dStop += TAU;
                if (
                  v.mbgPhase === "keliling" &&
                  v.mbgDeliveredDay !== simDay &&
                  ck.minutes >= MBG_SEEK_FROM &&
                  ck.minutes < 13 * 60 + 15 &&
                  dStop < 0.62
                ) {
                  v.mbgPhase = "menepi";
                  v.mbgDwell = 0;
                }
                if (v.mbgPhase === "menepi") {
                  // Abort a delivery that cannot reach the bay (e.g.
                  // the owner's vehicle parked in it) instead of
                  // queueing in the lane all afternoon.
                  v.mbgDwell = (v.mbgDwell ?? 0) + dt;
                  if (ck.minutes > 13 * 60 + 20 || v.mbgDwell > 150) {
                    v.mbgPhase = "keliling";
                    v.mbgDeliveredDay = simDay;
                  }
                  laneTarget = MBG_BAY_R;
                  // Brake proportionally onto the stop angle.
                  target = Math.min(target, Math.max(0.01, dStop * 0.11));
                  if (dStop < 0.006 && v.speed < 0.03) {
                    v.angle = MBG_STOP_ANGLE;
                    v.speed = 0;
                    v.mbgPhase = "antar";
                    v.mbgDwell = 0;
                    target = 0;
                  }
                } else if (v.mbgPhase === "antar") {
                  laneTarget = MBG_BAY_R;
                  target = 0;
                  v.mbgDwell = (v.mbgDwell ?? 0) + dt;
                  const dwell = v.mbgDwell;
                  if ((ck.minutes >= MBG_DEPART_FROM && dwell >= 6) || dwell >= 30) {
                    v.mbgPhase = "gabung";
                  }
                } else if (v.mbgPhase === "gabung") {
                  // Merge only into a clear window: nobody alongside or
                  // close behind/ahead on the ring.
                  let clear = true;
                  for (const o of fleet) {
                    if (o === v) continue;
                    let dA = (o.angle - v.angle) % TAU;
                    if (dA > Math.PI) dA -= TAU;
                    if (Math.abs(dA) * ROAD_R < (v.len + o.len) / 2 + 4.5) {
                      clear = false;
                      break;
                    }
                  }
                  if (drivenOnRing) {
                    let dA =
                      (Math.atan2(drivenOnRing.position.z, drivenOnRing.position.x) - v.angle) %
                      TAU;
                    if (dA > Math.PI) dA -= TAU;
                    if (Math.abs(dA) * ROAD_R < v.len / 2 + 6.5) clear = false;
                  }
                  if (clear || v.laneR > MBG_BAY_R + 0.4) {
                    laneTarget = ROAD_R;
                    target = v.cruise;
                    if (v.laneR > ROAD_R - 0.25) {
                      v.laneR = ROAD_R;
                      v.mbgPhase = "keliling";
                      v.mbgDeliveredDay = simDay;
                    }
                  } else {
                    laneTarget = MBG_BAY_R;
                    target = 0;
                  }
                }
              }
              // Nearest vehicle ahead on the circle. A vehicle pulled
              // fully clear of the lane (the MBG in its bay) is ignored
              // so traffic passes it; while it is still pulling in or
              // merging (laneR >= 35.6) followers queue behind it.
              let bestGap = Infinity;
              let aheadSpeed = 0;
              for (const o of fleet) {
                if (o === v) continue;
                if (o.laneR < 35.6) continue;
                let dA = (o.angle - v.angle) % TAU;
                if (dA < 0) dA += TAU;
                const gap = dA * ROAD_R - (v.len + o.len) / 2;
                if (gap < bestGap) {
                  bestGap = gap;
                  aheadSpeed = o.speed;
                }
              }
              // The owner's driven vehicle counts as a vehicle ahead.
              if (drivenOnRing && v.laneR >= 35.6) {
                let dA =
                  (Math.atan2(drivenOnRing.position.z, drivenOnRing.position.x) - v.angle) % TAU;
                if (dA < 0) dA += TAU;
                const gap = dA * ROAD_R - v.len / 2 - 2.2;
                if (gap < bestGap) {
                  bestGap = gap;
                  aheadSpeed = Math.abs(world.drive.speed) / ROAD_R;
                }
              }
              if (bestGap < 9) {
                const follow = aheadSpeed * THREE.MathUtils.clamp((bestGap - 1.5) / 7.5, 0, 1);
                target = Math.min(target, follow);
                if (bestGap < 1.2) target = 0;
              }
              // Give way to people on the road band near the front bumper.
              const ryNow = v.group.rotation.y;
              const fx = v.group.position.x + Math.sin(ryNow) * (v.len / 2 + 0.8);
              const fz = v.group.position.z + Math.cos(ryNow) * (v.len / 2 + 0.8);
              let giveWay = false;
              if (!world.drive.kind && Math.hypot(world.ownerPos.x - fx, world.ownerPos.z - fz) < 5.2) {
                giveWay = true;
              }
              if (!giveWay) {
                for (const ch of world.chars.values()) {
                  const gp = ch.rig.group.position;
                  if (
                    Math.abs(Math.hypot(gp.x, gp.z) - ROAD_R) < 3.6 &&
                    Math.hypot(gp.x - fx, gp.z - fz) < 5.2
                  ) {
                    giveWay = true;
                    break;
                  }
                }
              }
              // The owner's driven vehicle crossing the ring also blocks.
              if (
                !giveWay &&
                drivenVeh &&
                !drivenOnRing &&
                Math.hypot(drivenVeh.position.x - fx, drivenVeh.position.z - fz) < 5.5
              ) {
                giveWay = true;
              }
              if (giveWay) target = 0;
              // Smooth accel, firmer braking.
              const rate = target < v.speed ? 0.35 : 0.07;
              v.speed += THREE.MathUtils.clamp(target - v.speed, -rate * dt, rate * dt);
              if (v.speed < 0.0005 && target === 0) v.speed = 0;
              v.angle = (v.angle + v.speed * dt) % TAU;
              // Lane radius eases toward its target only while rolling,
              // so a queued MBG never slides sideways at a standstill.
              const prevLaneR = v.laneR;
              const laneRate = 1.15 * Math.min(1, v.speed / Math.max(v.cruise, 0.001) + 0.12);
              v.laneR += THREE.MathUtils.clamp(laneTarget - v.laneR, -laneRate * dt, laneRate * dt);
              const radialVel = dt > 0 ? (v.laneR - prevLaneR) / dt : 0;
              const g = v.group;
              g.position.set(Math.cos(v.angle) * v.laneR, 1.52, Math.sin(v.angle) * v.laneR);
              // Heading follows the real velocity (tangent + lane-change
              // radial drift); at a standstill it keeps the tangent.
              const tangV = v.speed * v.laneR;
              if (tangV > 0.05 || Math.abs(radialVel) > 0.05) {
                const vx = -Math.sin(v.angle) * tangV + Math.cos(v.angle) * radialVel;
                const vz = Math.cos(v.angle) * tangV + Math.sin(v.angle) * radialVel;
                g.rotation.y = Math.atan2(vx, vz);
              } else {
                g.rotation.y = -v.angle;
              }
              const w = g.userData.wheels as
                | { spin: THREE.Group[]; steer?: THREE.Group[]; radius: number }
                | undefined;
              if (w) {
                const roll = (v.speed * v.laneR * dt) / w.radius;
                for (const s of w.spin) s.rotation.x += roll;
                // Front wheels steer into the ring curve, more while
                // changing lanes (pulling in / merging).
                const steerVis = 0.055 + THREE.MathUtils.clamp(-radialVel * 0.22, -0.3, 0.3);
                if (w.steer) for (const s of w.steer) s.rotation.y = steerVis;
              }
            }
          }

          // --- ships: one big cargo ship + one small boat on
          // elliptical sea lanes around BOTH islands (opposite
          // directions), clear of both shores, the pier, the
          // lighthouse and the Barelang Bridge. Heading follows the
          // ellipse tangent. Hulls bob/roll with a foam wake.
          for (const s of ambRefs.ships) {
            s.angle += s.angSpeed * dt;
            const g = s.group;
            g.position.set(
              s.cx + Math.cos(s.angle) * s.rx,
              -0.5 + Math.sin(t * 0.8 + s.phase) * s.bobAmp,
              Math.sin(s.angle) * s.rz,
            );
            const vx = -Math.sin(s.angle) * s.rx * Math.sign(s.angSpeed);
            const vz = Math.cos(s.angle) * s.rz * Math.sign(s.angSpeed);
            g.rotation.y = Math.atan2(vx, vz);
            g.rotation.z = Math.sin(t * 0.6 + s.phase) * 0.018;
            g.rotation.x = Math.sin(t * 0.45 + s.phase * 1.7) * 0.008;
            const wake = g.userData.wake as THREE.Mesh | undefined;
            if (wake) {
              const wm = wake.material as THREE.MeshBasicMaterial;
              wm.opacity = 0.2 + 0.09 * Math.sin(t * 2 + s.phase);
            }
          }

          // --- characters: daily activity cycle driven by the sim clock ---
          const nowMs = Date.now();
          let charIdx = 0;
          for (const ch of world.chars.values()) {
            const g = ch.rig.group;
            const idx = charIdx++;
            const emp = ch.data;
            const isSecurity = emp.presetKey === "security";
            // An approved task step in progress wins over the routine
            // work schedule — but never over prayer, meals, or sleep:
            // the approval chain pauses for those, exactly like a real
            // office, and the Tim panel label says the same thing.
            const sched = activityFor(emp, ck.minutes);
            const onTask =
              emp.status === "working" &&
              sched.key !== "sholat" &&
              sched.key !== "makan" &&
              sched.key !== "tidur";
            const act = onTask
              ? { key: "bekerja", label: "Bekerja (tugas)" }
              : sched;
            if (act.key !== ch.activityKey) {
              // Leaving the current furniture spot starts with its exit
              // chain — sideways out of the chair, down the aisle —
              // before the normal door/hub route to the new spot.
              const exit = ch.activityKey === "" ? [] : exitChain(ch.spot, g.position);
              ch.activityKey = act.key;
              ch.atSpot = false;
              ch.settled = false;
              ch.stillTime = 0;
              ch.relaxed = false;
              ch.strollPhase = 0;
              ch.strollPoint = null;
              ch.lastX = g.position.x;
              ch.lastZ = g.position.z;
              if (isSecurity) {
                ch.patrolIdx = 0;
                const [px, pz] = PATROL[0] ?? [21.5, 10.6];
                ch.target = new THREE.Vector3(px, 0, pz);
                ch.waypoints = routeTo(g.position, ch.target);
              } else if (onTask) {
                ch.spot = spotFor(emp, idx, idx);
                ch.waypoints = [...exit, ...routeToSpot(g.position, ch.spot)];
              } else {
                ch.spot = activitySpot(emp, act.key, idx);
                ch.waypoints = [...exit, ...routeToSpot(g.position, ch.spot)];
              }
            }
            ch.activityLabel = act.label;
            // Movement target: the CURRENT waypoint, followed in order —
            // door, footpath hubs, door, spot. (This used to aim straight
            // at the final spot and merely pop waypoints it passed near,
            // which is why people walked at walls and slid through them.)
            let dest: THREE.Vector3;
            if (isSecurity) {
              // Patrol walks the footpath network like everyone else:
              // waypoints come from PATROL_LEGS (ribbon centre lines,
              // slab lanes, the zebra ray) — never a straight line
              // across grass or asphalt.
              const wp0 = ch.waypoints[0];
              if (wp0 && Math.hypot(g.position.x - wp0.x, g.position.z - wp0.z) < 0.35) {
                ch.waypoints.shift();
              }
              const distTarget = Math.hypot(g.position.x - ch.target.x, g.position.z - ch.target.z);
              if (ch.waypoints.length === 0 && distTarget < 0.35 && t > ch.patrolPauseUntil) {
                const fromIdx = ch.patrolIdx;
                ch.patrolIdx = (ch.patrolIdx + 1) % PATROL.length;
                const [px, pz] = PATROL[ch.patrolIdx] ?? [21.5, 10.6];
                ch.target = new THREE.Vector3(px, 0, pz);
                ch.waypoints = patrolWaypoints(fromIdx);
                ch.patrolPauseUntil = t + 4;
              }
              dest = ch.waypoints[0] ?? ch.target;
              if (Math.hypot(dest.x - g.position.x, dest.z - g.position.z) > 0.35) {
                ch.activityLabel = "Berjalan (patroli)";
              }
            } else {
              const wp = ch.waypoints[0];
              if (wp && Math.hypot(g.position.x - wp.x, g.position.z - wp.z) < 0.35) {
                ch.waypoints.shift();
              }
              const toSpot = Math.hypot(ch.spot.pos.x - g.position.x, ch.spot.pos.z - g.position.z);
              const rawAtSpot =
                ch.waypoints.length === 0 && (toSpot < 0.3 || (ch.relaxed && toSpot < 1.15));
              // Latch bed arrival: the lying anchor is LIE_Z_OFF from
              // the bed-centre spot, outside the 0.3 arrival radius —
              // without this latch the sleeper stood back up the very
              // next frame ("tidurnya berdiri").
              if (rawAtSpot && ch.spot.pose === "lie") ch.settled = true;
              ch.atSpot =
                rawAtSpot ||
                (ch.settled &&
                  ch.spot.pose === "lie" &&
                  ch.waypoints.length === 0 &&
                  toSpot < 1.05);
              // --- Idle-work stroll (see STROLL_POINTS). A REAL
              // waypoint trip: out through the desk's exit chain to an
              // open-floor point, a short pause there, then back in
              // through the entry chain to sit again. The block this
              // replaces re-aimed `dest` at a random office point on
              // EVERY frame the employee counted as "at" the desk —
              // the arrival radius and the wander target cancelled each
              // other, so every employee orbited their own chair at
              // full walking speed all day: never seated, never gone.
              // That was the "karyawan nyangkut di meja & kursi" bug.
              if (ch.strollPhase === 1 && ch.waypoints.length === 0) {
                ch.strollPhase = 2;
                ch.strollUntil = t + 5 + Math.random() * 4;
              } else if (ch.strollPhase === 2 && t > ch.strollUntil) {
                ch.strollPhase = 3;
                ch.waypoints = routeToSpot(g.position, ch.spot);
              } else if (ch.strollPhase === 3 && ch.atSpot) {
                ch.strollPhase = 0;
                ch.strollPoint = null;
                ch.wanderAt = t + 120 + Math.random() * 120;
              }
              if (
                ch.strollPhase === 0 &&
                ch.atSpot &&
                act.key === "bekerja" &&
                emp.status === "idle" &&
                t > ch.wanderAt
              ) {
                const pts = STROLL_POINTS[emp.zone] ?? [];
                const pick = pts[Math.floor(Math.random() * pts.length)];
                if (pick) {
                  ch.strollPhase = 1;
                  ch.strollPoint = new THREE.Vector3(pick[0], 0, pick[1]);
                  ch.waypoints = [...exitChain(ch.spot, g.position), ch.strollPoint.clone()];
                } else {
                  ch.wanderAt = t + 30;
                }
              }
              if (ch.strollPhase === 2 && ch.strollPoint) {
                dest = ch.strollPoint;
                ch.activityLabel = "Berkeliling area kerja";
              } else {
                dest = ch.waypoints[0] ?? ch.spot.pos;
                if (ch.strollPhase === 1) {
                  ch.activityLabel = "Berkeliling area kerja";
                } else if (!ch.atSpot) {
                  ch.activityLabel =
                    act.key === "sholat"
                      ? "Berjalan ke Mushala"
                      : act.key === "tidur"
                        ? "Berjalan ke Mess"
                        : act.key === "makan"
                          ? "Berjalan makan siang"
                          : act.key === "bekerja"
                            ? "Berjalan ke meja kerja"
                            : "Berjalan";
                }
              }
            }
            const dist = Math.hypot(dest.x - g.position.x, dest.z - g.position.z);
            // Settled in bed: the mover must NOT walk back to the
            // bed-centre spot from the lying anchor — that walk-back
            // is what stood sleepers up again every other frame.
            const lieDesired = ch.spot.pose === "lie" && ch.atSpot;
            {
              if (!lieDesired && dist > 0.22) {
                const dirV = dest.clone().sub(g.position).setY(0).normalize();
                const step = Math.min(dist, dt * 2.1);
                const px0 = g.position.x;
                const pz0 = g.position.z;
                let nx = px0 + dirV.x * step;
                let nz = pz0 + dirV.z * step;
                [nx, nz] = resolveWalls(px0, pz0, nx, nz);
                [nx, nz] = resolveObstacles(nx, nz, 0.28);
                if (hillBlocked(nx, nz)) {
                  nx = px0;
                  nz = pz0;
                }
                g.position.x = nx;
                g.position.z = nz;
                // Feet EXACTLY on the real surface under the character
                // right now (grass 1.5, office floor 1.72, slab 1.54…),
                // smoothed so door thresholds read as a step. There is
                // deliberately NO vertical body bob: the walk cycle lives
                // in the leg/arm swings only, so the feet never leave
                // the ground (the old +0.045 bob read as floating).
                const gy = groundY(nx, nz);
                g.position.y += (gy - g.position.y) * Math.min(1, dt * 9);
                const want = Math.atan2(dirV.x, dirV.z);
                g.rotation.y += ((((want - g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 10);
                const swing = Math.sin(t * 9 + ch.phase) * 0.55;
                ch.rig.armL.rotation.x = swing;
                ch.rig.armR.rotation.x = -swing;
                ch.rig.legL.rotation.x = -swing * 0.8;
                ch.rig.legR.rotation.x = swing * 0.8;
                ch.rig.head.position.y = 1.42 + Math.abs(Math.sin(t * 9 + ch.phase)) * 0.02;
              } else {
                const restY = isSecurity ? groundY(g.position.x, g.position.z) : ch.spot.floorY;
                const sitting = ch.spot.pose === "sit" && !isSecurity;
                g.position.y += ((restY - (sitting ? 0.34 : 0)) - g.position.y) * Math.min(1, dt * 9);
                if (sitting) {
                  ch.rig.legL.rotation.x = -1.35;
                  ch.rig.legR.rotation.x = -1.35;
                  ch.rig.armL.rotation.x = -0.8 + Math.sin(t * 2.2 + ch.phase) * 0.06;
                  ch.rig.armR.rotation.x = -0.8 + Math.cos(t * 2.6 + ch.phase) * 0.06;
                } else {
                  ch.rig.legL.rotation.x *= 0.8;
                  ch.rig.legR.rotation.x *= 0.8;
                  ch.rig.armL.rotation.x = Math.sin(t * 1.6 + ch.phase) * 0.07;
                  ch.rig.armR.rotation.x = -Math.sin(t * 1.6 + ch.phase) * 0.07;
                }
                const want = ch.spot.facing;
                g.rotation.y += ((((want - g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 6);
                ch.rig.head.position.y = 1.42 + Math.sin(t * 1.8 + ch.phase) * 0.012;
              }
            }
            // --- sleep pose blend: climb in / lie down / get up are
            // eased over ~0.85s, never a snap. While settled, the body
            // eases onto the lying anchor (feet toward the frame foot,
            // head on the pillow, back on the blanket at LIE_Y) and
            // stays there; on waking the blend runs back down while
            // the mover steps sideways into the aisle beside the bed.
            ch.lieBlend += THREE.MathUtils.clamp(
              (lieDesired ? 1 : 0) - ch.lieBlend,
              -dt / 0.85,
              dt / 0.85,
            );
            if (ch.lieBlend > 0.001) {
              if (lieDesired) {
                const k = 1 - Math.exp(-dt * 3.2);
                g.position.x += (ch.spot.pos.x - g.position.x) * k;
                g.position.z += (ch.spot.pos.z + LIE_Z_OFF - g.position.z) * k;
                g.rotation.y +=
                  ((((0 - g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) *
                  Math.min(1, dt * 4);
              }
              g.position.y = Math.max(
                g.position.y,
                1.72 + (LIE_Y - 1.72) * ch.lieBlend,
              );
              g.rotation.x = LIE_ROT_X * ch.lieBlend;
              const relax = 1 - ch.lieBlend * 0.9;
              ch.rig.armL.rotation.x *= relax;
              ch.rig.armR.rotation.x *= relax;
              ch.rig.legL.rotation.x *= relax;
              ch.rig.legR.rotation.x *= relax;
              ch.rig.label.visible = ch.lieBlend < 0.5;
            } else {
              g.rotation.x = 0;
              ch.rig.label.visible = true;
              // Final step up onto the mattress: rise over the frame
              // edge instead of walking through it at floor height.
              if (ch.spot.pose === "lie" && !ch.atSpot) {
                const toBed = Math.hypot(ch.spot.pos.x - g.position.x, ch.spot.pos.z - g.position.z);
                if (toBed < 1.45) {
                  g.position.y = Math.max(
                    g.position.y,
                    1.72 + 0.45 * (1 - toBed / 1.45),
                  );
                }
              }
            }
            // --- stall recovery: trying to move but not moving -> the
            // current waypoint/target is unreachable from here. Skip it
            // (or accept the final spot from a little further away)
            // instead of pushing against the blocker forever.
            const movedFrame = Math.hypot(g.position.x - ch.lastX, g.position.z - ch.lastZ);
            ch.lastX = g.position.x;
            ch.lastZ = g.position.z;
            if (!lieDesired && dist > 0.22 && movedFrame < dt * 0.1) {
              ch.stillTime += dt;
            } else {
              ch.stillTime = 0;
            }
            if (ch.stillTime > 3.5) {
              ch.stillTime = 0;
              if (isSecurity) {
                if (ch.waypoints.length > 0) {
                  ch.waypoints.shift();
                } else {
                  const fromIdx = ch.patrolIdx;
                  ch.patrolIdx = (ch.patrolIdx + 1) % PATROL.length;
                  const [npx, npz] = PATROL[ch.patrolIdx] ?? [21.5, 10.6];
                  ch.target = new THREE.Vector3(npx, 0, npz);
                  ch.waypoints = patrolWaypoints(fromIdx);
                }
              } else if (ch.waypoints.length > 0) {
                ch.waypoints.shift();
              } else {
                ch.relaxed = true;
              }
            }
            ch.bubble.sprite.visible = nowMs < ch.bubbleUntil;
            // Selection ring: pulses gently under the SELECTED employee
            // only — the "this is the active character" marker.
            if (p.selectedId === ch.data.id) {
              world.selectRing.visible = true;
              const pulse = 1 + Math.sin(t * 4) * 0.07;
              world.selectRing.scale.setScalar(pulse);
              world.selectRing.position.set(g.position.x, g.position.y + 0.06, g.position.z);
            }
          }
          if (p.selectedId == null || ![...world.chars.values()].some((c) => c.data.id === p.selectedId)) {
            world.selectRing.visible = false;
          }

          // --- roof cutaways: SOLID by default. A roof fades only while
          // its own trigger holds (see the registry comment for the full
          // rules): zone focus in orbit mode, the CEO inside while in
          // JELAJAH mode, or the camera very close above that building.
          // The old code faded on `ownerIn` in EVERY mode — in orbit the
          // CEO's routine keeps him at his office desk / Mess bed /
          // prayer mat most of the day, so those roofs were faded almost
          // permanently ("atap kantor selalu terbuka").
          for (const c of CUTAWAYS) {
            const camD = camera.position.distanceTo(c.center);
            const camAbove = camera.position.y > c.center.y + 1.5;
            if (!c.camNear && camD < c.radius * 1.35 && camAbove) c.camNear = true;
            else if (c.camNear && (camD > c.radius * 1.6 || !camAbove)) c.camNear = false;
            const ownerIn =
              p.mode === "jelajah" &&
              Math.hypot(world.ownerPos.x - c.center.x, world.ownerPos.z - c.center.z) < c.radius;
            const focusHit = p.mode === "orbit" && FOCUS_CUTAWAY[p.focusZone] === c.id;
            const want = c.camNear || ownerIn || focusHit ? 0.05 : 1;
            c.opacity += (want - c.opacity) * Math.min(1, dt * 6);
            if (Math.abs(c.opacity - want) < 0.01) c.opacity = want;
            for (const m of c.mats) {
              m.opacity = c.opacity;
              m.depthWrite = c.opacity > 0.6;
            }
            c.roof.visible = c.opacity > 0.04;
          }

          // --- explore enter/exit transitions ---
          if (p.mode !== prevMode) {
            if (p.mode === "jelajah") {
              world.diagHold = false;
              // Taking control: remember exactly where the CEO stood so
              // leaving Jelajah can put him back there. If he was lying
              // in bed, he gets up first — no exploring while horizontal.
              if (world.routine.lieBlend > 0.3) {
                world.ownerPos.x = world.routine.spot.pos.x;
                world.ownerPos.z = world.routine.spot.pos.z + LIE_Z_OFF;
              }
              world.routine.lieBlend = 0;
              resetOwnerPose();
              world.returnPoint = world.ownerPos.clone();
              world.returning = false;
              world.routine.waypoints = [];
            } else {
              // Leaving Jelajah: a driven vehicle goes back to its bay
              // (never left blocking a road, never teleports along with
              // the CEO), and the CEO returns to his saved position and
              // resumes his clock-driven daily activities.
              if (world.drive.kind) {
                parkVehicleHome(world.drive.kind);
                world.drive.kind = null;
                world.drive.speed = 0;
                world.steerVis = 0;
                resetOwnerPose();
                if (world.returnPoint) world.ownerPos.copy(world.returnPoint);
                world.returning = false;
                world.routine.key = "";
              } else {
                world.returning = !!world.returnPoint;
                if (world.returning && world.returnPoint) {
                  world.routine.waypoints = routeTo(world.ownerPos, world.returnPoint);
                }
              }
              if (world.nearVehicle !== null) {
                world.nearVehicle = null;
                p.onNearVehicle(null);
              }
            }
            prevMode = p.mode;
          }

          // --- camera modes ---
          if (p.mode === "orbit") {
            controls.enabled = true;
            // "Mode Geser" toggle: primary drag becomes PAN instead of rotate.
            controls.mouseButtons.LEFT = p.panDrag ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
            controls.touches.ONE = p.panDrag ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
            world.owner.group.visible = true;
            if (p.focusNonce !== desired.nonce) {
              desired.nonce = p.focusNonce;
              const view = FOCUS_VIEWS[p.focusZone];
              desired.pos.set(...view.pos);
              desired.tgt.set(...view.tgt);
              desired.active = true;
              controls.autoRotate = false;
            }
            if (desired.active) {
              const k = 1 - Math.exp(-4.5 * dt);
              camera.position.lerp(desired.pos, k);
              controls.target.lerp(desired.tgt, k);
              if (camera.position.distanceTo(desired.pos) < 0.15) desired.active = false;
            }
            controls.update();
            // Keep the pan target on the two islands so users can't lose the scene.
            controls.target.x = THREE.MathUtils.clamp(controls.target.x, -60, 135);
            controls.target.z = THREE.MathUtils.clamp(controls.target.z, -60, 60);
            controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0, 24);
            // The CEO lives his daily routine while the owner watches.
            stepOwnerRoutine(dt, t, ck.minutes);
          } else {
            controls.enabled = false;
            const keys = p.keysRef.current ?? new Set<string>();
            const speed = 5.2;
            // Getting in / out of a vehicle happens HERE, on the spot:
            // the button that starts driving only exists while the CEO
            // stands next to the vehicle (see the proximity check in the
            // walking branch), so there is no teleport from across the
            // island. Stepping out leaves the vehicle where it stopped.
            if (p.driving !== prevDriving) {
              prevDriving = p.driving;
              if (p.driving && p.driveVehicle) {
                world.drive.kind = p.driveVehicle;
                world.drive.speed = 0;
                const veh = vehicleGroup(p.driveVehicle);
                if (veh) {
                  world.drive.angle = veh.rotation.y;
                  const off = p.driveVehicle === "moto" ? 1.15 : 1.8;
                  world.ownerPos.set(
                    veh.position.x + Math.cos(world.drive.angle) * off,
                    world.ownerY,
                    veh.position.z - Math.sin(world.drive.angle) * off,
                  );
                }
              } else if (world.drive.kind) {
                const veh = vehicleGroup(world.drive.kind);
                if (veh) {
                  const off = world.drive.kind === "moto" ? 1.15 : 1.8;
                  world.ownerPos.set(
                    veh.position.x + Math.cos(world.drive.angle) * off,
                    world.ownerY,
                    veh.position.z - Math.sin(world.drive.angle) * off,
                  );
                  world.ownerY = groundY(world.ownerPos.x, world.ownerPos.z);
                  world.owner.group.position.set(world.ownerPos.x, world.ownerY, world.ownerPos.z);
                  // Stepping off: the CEO reappears standing BESIDE the
                  // vehicle, back in a normal standing pose.
                  world.owner.group.visible = true;
                  world.owner.group.rotation.y = world.drive.angle;
                  resetOwnerPose();
                }
                world.drive.kind = null;
                world.drive.speed = 0;
                world.steerVis = 0;
              }
            }
            const driveVeh = world.drive.kind ? vehicleGroup(world.drive.kind) : null;
            if (p.driving && driveVeh && world.drive.kind) {
              // The CEO stays VISIBLE on/in the vehicle — he used to be
              // hidden outright here, which the owner reported as "SI
              // CEO ilang". He is posed on the seat every frame below.
              world.owner.group.visible = true;
              if (world.nearVehicle !== null) {
                world.nearVehicle = null;
                p.onNearVehicle(null);
              }
              const veh = driveVeh;
              const ds = world.drive;
              const isMoto = ds.kind === "moto";
              if (keys.has("w")) ds.speed = Math.min(ds.speed + dt * (isMoto ? 6.5 : 7), isMoto ? 8.5 : 11);
              else if (keys.has("s")) ds.speed = Math.max(ds.speed - dt * (isMoto ? 6.5 : 7), isMoto ? -3.5 : -4.5);
              else ds.speed *= Math.max(0, 1 - dt * 1.6);
              const steer = (keys.has("a") ? 1 : 0) - (keys.has("d") ? 1 : 0);
              if (Math.abs(ds.speed) > 0.05) {
                ds.angle += steer * dt * (isMoto ? 1.5 : 1.05) * Math.sign(ds.speed);
              }
              // Wheels: roll with the speed, front pair steers with the
              // input (smoothed through steerVis so it eases in/out).
              const wu = veh.userData.wheels as WheelSet | undefined;
              world.steerVis += (steer * (isMoto ? 0.42 : 0.38) - world.steerVis) * Math.min(1, dt * 8);
              if (wu) {
                const roll = (ds.speed * dt) / wu.radius;
                for (const g of wu.spin) g.rotation.x += roll;
                for (const piv of wu.steer) piv.rotation.y = world.steerVis;
              }
              // STRICT vehicle collision: walls, every obstacle, parked
              // vehicles, the other drivable vehicle, EVERY ambient
              // fleet vehicle (cars, motorbikes, the truck — all solid),
              // the hillside (tunnel corridor excepted) and the island
              // edge all block. Full move -> slide along one axis -> stop.
              const rad = isMoto ? 0.95 : 1.55;
              const others: { x: number; z: number; r: number }[] = [];
              const otherVeh = isMoto ? vehRefs.driveCar : vehRefs.moto;
              if (otherVeh) {
                others.push({ x: otherVeh.position.x, z: otherVeh.position.z, r: isMoto ? 1.7 : 1.0 });
              }
              for (const av of vehRefs.ambient) {
                others.push({ x: av.group.position.x, z: av.group.position.z, r: av.radius });
              }
              const stepLen = ds.speed * dt;
              const tx = veh.position.x + Math.sin(ds.angle) * stepLen;
              const tz = veh.position.z + Math.cos(ds.angle) * stepLen;
              if (!vehicleCollides(tx, tz, rad, others)) {
                veh.position.x = tx;
                veh.position.z = tz;
              } else if (!vehicleCollides(tx, veh.position.z, rad, others)) {
                veh.position.x = tx;
                ds.speed *= 0.55;
              } else if (!vehicleCollides(veh.position.x, tz, rad, others)) {
                veh.position.z = tz;
                ds.speed *= 0.55;
              } else {
                ds.speed = 0;
              }
              veh.position.y = groundY(veh.position.x, veh.position.z) + 0.02;
              veh.rotation.order = "YXZ";
              veh.rotation.y = ds.angle;
              // Pitch with the bridge ramps (nose up climbing east,
              // nose down descending), flat everywhere else.
              {
                const slope =
                  veh.position.x > 40 && veh.position.x < 102 && Math.abs(veh.position.z) < 4
                    ? (bridgeDeckY(veh.position.x + 1.2) - bridgeDeckY(veh.position.x - 1.2)) / 2.4
                    : 0;
                veh.rotation.x = -Math.atan(slope * Math.sin(ds.angle));
              }
              world.ownerPos.set(veh.position.x, world.ownerY, veh.position.z);
              // --- Rider pose: the CEO sits ON the vehicle, every frame.
              // Moto: hips on the seat (local z -0.18), thighs forward,
              // feet splayed to the pegs, arms reaching forward-down to
              // the handlebar, body leaning into the steer. Car: seated
              // at the driver seat of the open-top, hands to the wheel.
              {
                const o = world.owner;
                const cosA = Math.cos(ds.angle);
                const sinA = Math.sin(ds.angle);
                const lx = isMoto ? 0 : -0.4;
                const lz = isMoto ? -0.18 : -0.28;
                const wx = veh.position.x + lx * cosA + lz * sinA;
                const wz = veh.position.z - lx * sinA + lz * cosA;
                o.group.position.set(wx, veh.position.y + (isMoto ? 0.48 : 0.31), wz);
                o.group.rotation.y = ds.angle;
                o.group.rotation.z = isMoto ? -world.steerVis * 0.35 : 0;
                o.legL.rotation.x = isMoto ? -1.05 : -1.25;
                o.legR.rotation.x = isMoto ? -1.05 : -1.25;
                o.legL.rotation.z = isMoto ? 0.3 : 0;
                o.legR.rotation.z = isMoto ? -0.3 : 0;
                o.armL.rotation.x = isMoto ? -1.0 : -0.95;
                o.armR.rotation.x = isMoto ? -1.0 : -0.95;
                o.head.position.y = 1.42;
                o.label.visible = true;
              }
              const backDist = isMoto ? 6.5 : 8.5;
              const back = new THREE.Vector3(
                veh.position.x - Math.sin(ds.angle) * backDist,
                veh.position.y + (isMoto ? 3.4 : 3.9),
                veh.position.z - Math.cos(ds.angle) * backDist,
              );
              camera.position.lerp(back, 1 - Math.exp(-5 * dt));
              camera.lookAt(veh.position.x + Math.sin(ds.angle) * 4, veh.position.y + 0.6, veh.position.z + Math.cos(ds.angle) * 4);
            } else {
              world.owner.group.visible = true;
              // Camera yaw & pitch: Q/E rotate, and the ARROW keys rotate
              // (left/right) and tilt (up/down) — arrows NEVER translate
              // the character. Only WASD moves (owner's locked scheme).
              if (keys.has("q")) world.yaw += dt * 1.9;
              if (keys.has("e")) world.yaw -= dt * 1.9;
              if (keys.has("arrowleft")) world.yaw += dt * 1.9;
              if (keys.has("arrowright")) world.yaw -= dt * 1.9;
              if (keys.has("arrowup")) world.camH = THREE.MathUtils.clamp(world.camH - dt * 4.5, 2.6, 9.5);
              if (keys.has("arrowdown")) world.camH = THREE.MathUtils.clamp(world.camH + dt * 4.5, 2.6, 9.5);
              const fwd = new THREE.Vector3(-Math.sin(world.yaw), 0, -Math.cos(world.yaw));
              const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
              const move = new THREE.Vector3();
              if (keys.has("w")) move.add(fwd);
              if (keys.has("s")) move.sub(fwd);
              if (keys.has("a")) move.sub(right);
              if (keys.has("d")) move.add(right);
              if (move.lengthSq() > 0) {
                move.normalize().multiplyScalar(speed * dt);
                const prev = world.ownerPos.clone();
                world.ownerPos.add(move);
                // Land bound covers BOTH islands + the bridge deck
                // corridor: over the sea the step is refused, so the
                // CEO can cross the Barelang deck but never walk off
                // its side or across the water.
                if (!walkableGround(world.ownerPos.x, world.ownerPos.z)) world.ownerPos.copy(prev);
                else {
                  const [rx2, rz2] = resolveWalls(prev.x, prev.z, world.ownerPos.x, world.ownerPos.z);
                  const [ox2, oz2] = resolveObstacles(rx2, rz2, 0.28);
                  world.ownerPos.x = ox2;
                  world.ownerPos.z = oz2;
                  // Railing clamp: an obstacle push on the deck can
                  // never shove the CEO past the rail line.
                  if (world.ownerPos.x > 44 && world.ownerPos.x < 100) {
                    world.ownerPos.z = THREE.MathUtils.clamp(world.ownerPos.z, -3.3, 3.3);
                  }
                  if (hillBlocked(world.ownerPos.x, world.ownerPos.z)) world.ownerPos.copy(prev);
                }
                world.owner.group.rotation.y = Math.atan2(move.x, move.z);
                world.owner.armL.rotation.x = Math.sin(t * 9) * 0.55;
                world.owner.armR.rotation.x = -Math.sin(t * 9) * 0.55;
                world.owner.legL.rotation.x = -Math.sin(t * 9) * 0.45;
                world.owner.legR.rotation.x = Math.sin(t * 9) * 0.45;
              } else {
                world.owner.armL.rotation.x *= 0.85;
                world.owner.armR.rotation.x *= 0.85;
                world.owner.legL.rotation.x *= 0.85;
                world.owner.legR.rotation.x *= 0.85;
              }
              // Simple jump (Space): small hop with gravity, lands back
              // on the same ground level.
              if (keys.has("space") && world.jumpY <= 0 && world.jumpVy === 0) {
                world.jumpVy = 5.4;
              }
              if (world.jumpVy !== 0 || world.jumpY > 0) {
                world.jumpVy -= 13.5 * dt;
                world.jumpY += world.jumpVy * dt;
                if (world.jumpY <= 0) {
                  world.jumpY = 0;
                  world.jumpVy = 0;
                }
              }
              // GROUNDING: the CEO's feet sit on groundY() — the real
              // surface under him (grass, office floor, parking slab,
              // road, hillside) — smoothed so thresholds read as steps.
              // The only time he leaves the ground is the Space jump,
              // which always lands back on the same surface.
              const gy = groundY(world.ownerPos.x, world.ownerPos.z);
              world.ownerY += (gy - world.ownerY) * Math.min(1, dt * 10);
              world.ownerPos.y = world.ownerY;
              world.owner.group.position.set(
                world.ownerPos.x,
                world.ownerY + world.jumpY,
                world.ownerPos.z,
              );
              // Proximity: which drivable vehicle (if any) is within
              // reach right now? App shows the drive button only then.
              {
                let near: VehicleKind | null = null;
                let best = 3.4;
                if (vehRefs.driveCar) {
                  const d = Math.hypot(world.ownerPos.x - vehRefs.driveCar.position.x, world.ownerPos.z - vehRefs.driveCar.position.z);
                  if (d < best) { best = d; near = "car"; }
                }
                if (vehRefs.moto) {
                  const d = Math.hypot(world.ownerPos.x - vehRefs.moto.position.x, world.ownerPos.z - vehRefs.moto.position.z);
                  if (d < best) { best = d; near = "moto"; }
                }
                if (near !== world.nearVehicle) {
                  world.nearVehicle = near;
                  p.onNearVehicle(near);
                }
              }
              const camPos = new THREE.Vector3(
                world.ownerPos.x + Math.sin(world.yaw) * world.camD,
                Math.max(world.camH, world.ownerY + 2.4) + world.jumpY * 0.4,
                world.ownerPos.z + Math.cos(world.yaw) * world.camD,
              );
              camera.position.lerp(camPos, 1 - Math.exp(-6 * dt));
              camera.lookAt(world.ownerPos.x, world.ownerY + 1.55 + world.jumpY * 0.4, world.ownerPos.z);
            }
          }

          // --- live status readout (screen-reader / verification) ---
          // Throttled to 1 Hz and written only when the text actually
          // changes, so it never keeps the DOM mutating continuously.
          debugTimer += dt;
          if (debugTimer > 1 && debugRef.current) {
            debugTimer = 0;
            const o = world.ownerPos;
            const c = camera.position;
            const tg = controls.target;
            const carPos = vehRefs.driveCar?.position;
            // Per-employee live state: name(x,z,state) — "duduk" means
            // arrived & settled at the current activity spot (desk,
            // shaf, dining chair, bed), "jalan" means en route. This is
            // the measured proof that nobody is stuck orbiting their
            // own desk/chair.
            const tim = [...world.chars.values()]
              .map((ch) => {
                const gp = ch.rig.group.position;
                return `${ch.name}(${gp.x.toFixed(1)},${gp.z.toFixed(1)},${ch.lieBlend > 0.5 ? "tidur" : ch.atSpot ? "duduk" : "jalan"})`;
              })
              .join(" ");
            const text =
              `STATUS3D mode=${p.mode} karakter=${o.x.toFixed(2)},${o.z.toFixed(2)} ` +
              `tanah=${groundY(o.x, o.z).toFixed(2)} kaki=${world.owner.group.position.y.toFixed(2)} ` +
              `kamera=${c.x.toFixed(2)},${c.z.toFixed(2)} target=${tg.x.toFixed(2)},${tg.z.toFixed(2)}` +
              (carPos ? ` mobil=${carPos.x.toFixed(2)},${carPos.z.toFixed(2)}` : "") +
              ` dekat=${world.nearVehicle ?? "-"} kendarai=${world.drive.kind ?? "-"} rutinitas=${world.routine.label || "-"} ` +
              `mbg=${vehRefs.ambient.find((v) => v.kind === "mbg")?.mbgPhase ?? "-"} ` +
              `pancuran=${FOUNTAIN.x},${FOUNTAIN.z} jembatan=${BRIDGE.pylonXs.join("/")},${BRIDGE.z} masjid=${MASJID.x},${MASJID.z} ` +
              `jam=${label} cahaya=${lastPhase} fps=${world.fps} tim=${tim}`;
            if (text !== lastDebugText) {
              lastDebugText = text;
              debugRef.current.textContent = text;
            }
          }

          renderer.render(scene, camera);
        } catch (err) {
          console.error("Island render error", err);
        }
      };
      // Paint the first frame synchronously so the island is visible even
      // before the first rAF tick lands (never a blank sky-blue canvas).
      try {
        renderer.render(scene, camera);
      } catch (err) {
        console.error("Island first-frame render error", err);
      }
      animate();

      return () => {
        disposed = true;
        cancelAnimationFrame(raf);
        ro.disconnect();
        renderer.domElement.removeEventListener("pointerdown", onDown);
        renderer.domElement.removeEventListener("pointerup", onUp);
        renderer.domElement.removeEventListener("pointerdown", onLookDown);
        renderer.domElement.removeEventListener("pointermove", onLookMove);
        window.removeEventListener("pointerup", onLookUp);
        renderer.domElement.removeEventListener("wheel", onWheel);
        window.removeEventListener("office-pan", onPanEvent);
        controls.dispose();
        renderer.dispose();
        mount.removeChild(renderer.domElement);
        worldRef.current = null;
      };
    } catch (err) {
      console.error("Island init error", err);
      setError("Adegan 3D gagal dimuat di perangkat ini.");
    }
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Sync employees -> characters -----------------------------------------
  useEffect(() => {
    const world = worldRef.current;
    if (!world || !ready) return;
    const scene = world.scene;
    const kantorList = props.employees.filter((e) => e.zone === "kantor");
    const meetingList = props.employees.filter((e) => e.zone === "meeting");
    const seen = new Set<number>();
    for (const emp of props.employees) {
      seen.add(emp.id);
      const spot = spotFor(
        emp,
        kantorList.findIndex((e) => e.id === emp.id),
        meetingList.findIndex((e) => e.id === emp.id),
      );
      const existing = world.chars.get(emp.id);
      if (!existing) {
        const rig = makeCharacter({
          name: emp.name,
          shirt: new THREE.Color(emp.color).getHex(),
          seed: emp.id,
          sunglasses: emp.presetKey === "ceo",
          cap: emp.presetKey === "security",
        });
        rig.group.position.set(spot.pos.x, spot.floorY, spot.pos.z);
        rig.group.rotation.y = spot.facing;
        rig.group.traverse((o) => { o.userData.eid = emp.id; });
        const bubble = bubbleSprite();
        bubble.sprite.position.y = 3.15;
        rig.group.add(bubble.sprite);
        scene.add(rig.group);
        world.chars.set(emp.id, {
          rig,
          bubble,
          bubbleText: "",
          bubbleUntil: 0,
          target: spot.pos.clone(),
          spot,
          wanderAt: 25 + ((emp.id * 13) % 40),
          patrolIdx: 0,
          patrolPauseUntil: 0,
          phase: emp.id * 1.37,
          name: emp.name,
          data: emp,
          waypoints: [],
          activityKey: "",
          activityLabel: "",
          atSpot: false,
          lastX: spot.pos.x,
          lastZ: spot.pos.z,
          stillTime: 0,
          relaxed: false,
          settled: false,
          lieBlend: 0,
          strollPhase: 0,
          strollPoint: null,
          strollUntil: 0,
        });
      } else {
        existing.data = emp;
        // Only the WORK spot may be overwritten here. This sync used to
        // replace ch.spot unconditionally on every data refresh, which
        // yanked the arrival target back to the desk while the employee
        // was mid-trip to the musholla/Mess — atSpot then never became
        // true at the destination and the walk label never cleared.
        if (existing.activityKey === "" || existing.activityKey === "bekerja") {
          existing.spot = spot;
        }
        if (emp.status === "working" || emp.status === "resting" || emp.status === "break") {
          existing.target = spot.pos.clone();
        }
        (existing.rig.body.material as THREE.MeshStandardMaterial).color.set(emp.color);
        if (existing.name !== emp.name) {
          existing.name = emp.name;
          const parent = existing.rig.group;
          parent.remove(existing.rig.label);
          const label = labelSprite(emp.name, emp.color);
          label.position.y = 2.25;
          parent.add(label);
          existing.rig.label = label;
        }
      }
    }
    for (const [id, ch] of [...world.chars.entries()]) {
      if (!seen.has(id)) {
        scene.remove(ch.rig.group);
        world.chars.delete(id);
      }
    }
  }, [props.employees, ready]);

  // --- Sync chat -> speech bubbles -------------------------------------------
  useEffect(() => {
    const world = worldRef.current;
    if (!world || !ready) return;
    const latest = new Map<number, SceneMessage>();
    for (const m of props.messages) {
      if (m.employeeId != null && m.sender === "employee") latest.set(m.employeeId, m);
    }
    for (const [id, ch] of world.chars.entries()) {
      const m = latest.get(id);
      if (!m) continue;
      const shownAt = new Date(m.createdAt).getTime();
      if (Number.isNaN(shownAt)) continue;
      if (m.text !== ch.bubbleText) {
        ch.bubbleText = m.text;
        ch.bubble.redraw(m.text.length > 140 ? `${m.text.slice(0, 140)}…` : m.text);
        ch.bubbleUntil = shownAt + 30_000;
      }
    }
  }, [props.messages, ready]);

  return (
    <div className="absolute inset-0">
      <div ref={mountRef} className="h-full w-full touch-none" aria-label="Pulau kantor virtual 3D" role="img" />
      <p ref={debugRef} className="sr-only" aria-live="off">
        STATUS3D memuat
      </p>
      {error ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[#9fd8e8] p-6">
          <p className="max-w-sm text-center text-sm font-medium text-[#17252b]">{error}</p>
        </div>
      ) : null}
    </div>
  );
}
