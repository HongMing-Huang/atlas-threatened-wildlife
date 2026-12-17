import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import { Color, MeshPhongMaterial } from "three";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { PointsResponse, RegionItem, SpeciesItem } from "../lib/api";
import { categoryColor, escapeHtml, formatNumber } from "../lib/format";
import { useI18n } from "../lib/i18n";

interface GeoFeature {
  properties?: {
    ISO_A3?: string;
    ADM0_A3?: string;
  };
  geometry?: { type: string; coordinates: unknown };
}

interface GlobePoint {
  lat: number;
  lng: number;
  color: string;
  speciesId: string;
  nameEn: string;
  category: string;
}

interface GlobeViewProps {
  points: PointsResponse | null;
  regions: RegionItem[];
  selected: SpeciesItem | null;
  locateSignal?: number;
  onSelectSpecies: (id: string) => void;
  onSelectCountry: (code: string) => void;
}

function featureCode(feature: GeoFeature): string {
  const props = feature.properties ?? {};
  return props.ISO_A3 && props.ISO_A3 !== "-99" ? props.ISO_A3 : props.ADM0_A3 ?? "";
}

function flattenCoordinates(value: unknown, out: Array<[number, number]> = []): Array<[number, number]> {
  if (!Array.isArray(value)) return out;
  if (typeof value[0] === "number" && typeof value[1] === "number") {
    out.push([value[0], value[1]]);
    return out;
  }
  for (const child of value) flattenCoordinates(child, out);
  return out;
}

function featureCentroid(feature: GeoFeature): { lat: number; lng: number } | null {
  const coords = flattenCoordinates(feature.geometry?.coordinates);
  if (!coords.length) return null;
  let lat = 0;
  let lng = 0;
  let count = 0;
  let previous = coords[0][0];
  let offset = 0;
  for (const [x, y] of coords) {
    if (Math.abs(x - previous) > 180) offset += x > previous ? -360 : 360;
    previous = x;
    lng += x + offset;
    lat += y;
    count += 1;
  }
  return { lat: lat / count, lng: lng / count };
}

const GLOBE_RADIUS = 100;
const POINT_ALTITUDE = 0.006;

function radiusFor(category: string): number {
  if (category === "CR") return 0.18;
  if (category === "EN") return 0.15;
  if (category === "VU") return 0.13;
  return 0.11;
}

export function GlobeView({
  points,
  regions,
  selected,
  locateSignal = 0,
  onSelectSpecies,
  onSelectCountry,
}: GlobeViewProps) {
  const { tr } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [size, setSize] = useState({ width: 960, height: 720 });
  const [countries, setCountries] = useState<GeoFeature[]>([]);
  const [hoverCode, setHoverCode] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(
    () =>
      typeof window === "undefined" ||
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  const [interacting, setInteracting] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [pointHover, setPointHover] = useState(false);
  const idleTimer = useRef<number | null>(null);
  const countryClickTimer = useRef<number | null>(null);
  const pointHoverRef = useRef(false);
  const lastPointClickAt = useRef(0);
  const pointsRef = useRef<GlobePoint[]>([]);
  const selectSpeciesRef = useRef(onSelectSpecies);
  selectSpeciesRef.current = onSelectSpecies;

  // react-globe.gl suppresses clicks as soon as the pointer moves while
  // pressed, so a normal click with 1–2px of hand movement is treated as a
  // drag and no point event fires. Resolve clicks independently: project every
  // visible dot to screen space and pick the nearest one on pointerup.
  function speciesNear(clientX: number, clientY: number): GlobePoint | null {
    const globe = globeRef.current;
    const list = pointsRef.current;
    if (!globe || list.length === 0) return null;
    const canvas = globe.renderer().domElement;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const camera = globe.camera();
    const cameraDistance = Math.max(1, camera.position.length());
    const horizon = GLOBE_RADIUS / cameraDistance;
    let best: GlobePoint | null = null;
    let bestDistance = 22 * 22;
    for (const point of list) {
      const phi = ((90 - point.lat) * Math.PI) / 180;
      const theta = ((point.lng + 90) * Math.PI) / 180;
      const radius = GLOBE_RADIUS * (1 + POINT_ALTITUDE);
      const px = radius * Math.sin(phi) * Math.cos(theta);
      const py = radius * Math.cos(phi);
      const pz = radius * Math.sin(phi) * Math.sin(theta);
      const facing =
        (px * camera.position.x + py * camera.position.y + pz * camera.position.z) /
        (radius * cameraDistance);
      if (facing < horizon) continue; // dot is on the far side of the globe
      const screen = globe.getScreenCoords(point.lat, point.lng, POINT_ALTITUDE);
      const dx = screen.x - x;
      const dy = screen.y - y;
      const distance = dx * dx + dy * dy;
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      best = point;
    }
    return best;
  }

  // A user drag, pinch or wheel pauses the idle rotation briefly, then it
  // resumes on its own unless the visitor explicitly paused it.
  const markInteraction = useCallback(() => {
    setInteracting(true);
    if (idleTimer.current) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setInteracting(false), 2600);
  }, []);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const start = { x: 0, y: 0, time: 0, active: false };
    const onPointerDown = (event: PointerEvent) => {
      // Ignore overlay buttons: only presses that start on the globe canvas
      // can turn into a species selection.
      const target = event.target as HTMLElement | null;
      start.active = Boolean(target?.closest("canvas"));
      start.x = event.clientX;
      start.y = event.clientY;
      start.time = Date.now();
      markInteraction();
    };
    const onPointerUp = (event: PointerEvent) => {
      markInteraction();
      if (event.button !== 0) return;
      if (!start.active) return;
      start.active = false;
      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (moved > 6 || Date.now() - start.time > 700) return;
      const point = speciesNear(event.clientX, event.clientY);
      if (!point) return;
      lastPointClickAt.current = Date.now();
      selectSpeciesRef.current(point.speciesId);
    };
    const onWheel = () => markInteraction();
    const onTouchMove = () => markInteraction();
    element.addEventListener("pointerdown", onPointerDown);
    element.addEventListener("wheel", onWheel, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointerup", onPointerUp);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      if (countryClickTimer.current) window.clearTimeout(countryClickTimer.current);
    };
  }, [markInteraction]);

  useEffect(() => {
    function onVisibility() {
      setPageVisible(!document.hidden);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) setSize({ width: Math.max(320, box.width), height: Math.max(320, box.height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    fetch("/data/countries.geojson")
      .then((response) => response.json())
      .then((data: { features?: GeoFeature[] }) => setCountries(data.features ?? []))
      .catch(() => setCountries([]));
  }, []);

  const regionByCode = useMemo(() => {
    const map = new Map<string, RegionItem>();
    for (const region of regions) map.set(region.code, region);
    return map;
  }, [regions]);

  const maxScore = useMemo(
    () => Math.max(1, ...regions.map((region) => region.score)),
    [regions],
  );

  const globePoints = useMemo<GlobePoint[]>(() => {
    if (!points) return [];
    const result: GlobePoint[] = [];
    for (const [lat, lng, index] of points.points) {
      const entry = points.species[index];
      if (!entry) continue;
      result.push({
        lat,
        lng,
        color: categoryColor(entry.category),
        speciesId: entry.id,
        nameEn: entry.nameEn,
        category: entry.category,
      });
    }
    return result;
  }, [points]);
  pointsRef.current = globePoints;

  const material = useMemo(
    () =>
      new MeshPhongMaterial({
        color: new Color("#0a1d18"),
        emissive: new Color("#04110d"),
        emissiveIntensity: 0.55,
        shininess: 5,
        transparent: true,
        opacity: 0.97,
      }),
    [],
  );

  const shouldRotate = autoRotate && !interacting && !selected && pageVisible;

  useEffect(() => {
    const controls = globeRef.current?.controls?.();
    if (!controls) return;
    controls.autoRotate = shouldRotate;
    controls.autoRotateSpeed = 0.32;
  }, [shouldRotate]);

  useEffect(() => {
    if (!selected || !globeRef.current) return;
    globeRef.current.pointOfView(
      { lat: selected.lat, lng: selected.lng, altitude: 1.45 },
      900,
    );
  }, [selected?.id, locateSignal]);

  function capColor(feature: GeoFeature): string {
    const region = regionByCode.get(featureCode(feature));
    if (!region || region.score <= 0) return "rgba(0,0,0,0)";
    const strength = Math.min(1, Math.sqrt(region.score / maxScore));
    const alpha = 0.05 + strength * 0.3;
    return `rgba(255, 107, 82, ${alpha.toFixed(3)})`;
  }

  const hovered = hoverCode ? regionByCode.get(hoverCode) : null;

  return (
    <div className={`globe-wrap ${pointHover ? "is-point-hover" : ""}`} ref={wrapRef}>
      {countries.length > 0 && (
        <Globe
          ref={globeRef}
          width={size.width}
          height={size.height}
          backgroundColor="rgba(0,0,0,0)"
          globeMaterial={material}
          showAtmosphere
          atmosphereColor="#4fa889"
          atmosphereAltitude={0.17}
          polygonsData={countries}
          polygonAltitude={0.005}
          polygonCapColor={capColor}
          polygonSideColor={() => "rgba(4, 14, 11, 0.7)"}
          polygonStrokeColor={() => "rgba(126, 190, 164, 0.22)"}
          polygonsTransitionDuration={300}
          onPolygonHover={(polygon) =>
            setHoverCode(polygon ? featureCode(polygon as GeoFeature) : null)
          }
          onPolygonClick={(polygon) => {
            // A dot click can also intersect the country polygon underneath.
            // Skip the country filter while a dot is hovered, and let the
            // deferred handler bail out if a dot click landed just before.
            if (pointHoverRef.current) return;
            if (countryClickTimer.current) window.clearTimeout(countryClickTimer.current);
            countryClickTimer.current = window.setTimeout(() => {
              countryClickTimer.current = null;
              if (Date.now() - lastPointClickAt.current < 300) return;
              const feature = polygon as GeoFeature;
              const code = featureCode(feature);
              if (!regionByCode.has(code)) return;
              const centroid = featureCentroid(feature);
              if (centroid) {
                markInteraction();
                globeRef.current?.pointOfView({ ...centroid, altitude: 1.55 }, 850);
              }
              onSelectCountry(code);
            }, 80);
          }}
          pointsData={globePoints}
          pointsTransitionDuration={0}
          pointLat={(item) => (item as GlobePoint).lat}
          pointLng={(item) => (item as GlobePoint).lng}
          pointColor={(item) => (item as GlobePoint).color}
          pointAltitude={POINT_ALTITUDE}
          pointRadius={(item) => radiusFor((item as GlobePoint).category)}
          pointLabel={(item) => {
            const entry = item as GlobePoint;
            return `<div class="globe-label"><strong>${escapeHtml(entry.nameEn)}</strong><span>${entry.category} · ${tr("occurrence", "观测记录")}</span></div>`;
          }}
          onPointHover={(item) => {
            pointHoverRef.current = Boolean(item);
            setPointHover(Boolean(item));
          }}          onPointClick={(item) => {
            lastPointClickAt.current = Date.now();
            if (countryClickTimer.current) {
              window.clearTimeout(countryClickTimer.current);
              countryClickTimer.current = null;
            }
            markInteraction();
            onSelectSpecies((item as GlobePoint).speciesId);
          }}
          ringsData={selected ? [selected] : []}
          ringLat={(item) => (item as SpeciesItem).lat}
          ringLng={(item) => (item as SpeciesItem).lng}
          ringColor={() => ["rgba(255, 107, 82, 0.9)", "rgba(255, 107, 82, 0)"]}
          ringMaxRadius={2.6}
          ringPropagationSpeed={1.3}
          ringRepeatPeriod={1200}
          ringAltitude={0.01}
          onGlobeReady={() => {
            globeRef.current?.pointOfView({ lat: 16, lng: 8, altitude: 2.15 }, 0);
            const controls = globeRef.current?.controls?.();
            if (controls) {
              controls.autoRotate = true;
              controls.autoRotateSpeed = 0.32;
              controls.enableDamping = true;
              controls.dampingFactor = 0.08;
              controls.rotateSpeed = 0.55;
              controls.zoomSpeed = 0.65;
              controls.enablePan = false;
              controls.minDistance = 120;
              controls.maxDistance = 420;
              controls.minPolarAngle = 0.15;
              controls.maxPolarAngle = Math.PI - 0.15;
            }
            // High-DPI screens can double the render cost; 1.5x keeps the
            // globe crisp while reducing GPU work on laptops and phones.
            const renderer = (
              globeRef.current as unknown as {
                renderer?: () => { setPixelRatio?: (value: number) => void };
              }
            )?.renderer?.();
            renderer?.setPixelRatio?.(Math.min(window.devicePixelRatio || 1, 1.5));
          }}
        />
      )}

      {hovered && (
        <div className="globe-hover" role="status">
          <strong>{hovered.name}</strong>
          <span>
            {tr("urgency", "紧迫度")} {hovered.score} ·{" "}
            {tr(`${hovered.speciesCount} species`, `${hovered.speciesCount} 个物种`)} ·{" "}
            {tr(
              `${formatNumber(hovered.occurrences)} records`,
              `${formatNumber(hovered.occurrences)} 条记录`,
            )}
          </span>
          <span className="globe-hover__hint">
            {tr("Click to filter this region", "点击筛选该地区")}
          </span>
        </div>
      )}

      <div className="globe-controls">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setAutoRotate((value) => !value)}
          aria-label={autoRotate ? tr("Pause rotation", "暂停旋转") : tr("Resume rotation", "恢复旋转")}
          title={autoRotate ? tr("Pause rotation", "暂停旋转") : tr("Resume rotation", "恢复旋转")}
        >
          {autoRotate ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            markInteraction();
            globeRef.current?.pointOfView({ lat: 16, lng: 8, altitude: 2.15 }, 700);
          }}
          aria-label={tr("Reset view", "重置视角")}
          title={tr("Reset view", "重置视角")}
        >
          <RotateCcw size={16} />
        </button>
      </div>

      {countries.length === 0 && (
        <div className="globe-loading">
          <span className="spinner" />
          {tr("Loading global distribution…", "正在加载全球分布…")}
        </div>
      )}
    </div>
  );
}
