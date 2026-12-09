import type { Accent, MapAppearance } from "../preferences";
import { isWithinRegion, REGION } from "../region";
import type { Business, LatLng } from "../types";

// Only the Maps JavaScript features used here. No Places library, Map ID, or SDK dependency.
type Bounds = { north: number; south: number; east: number; west: number };
interface Listener {
  remove(): void;
}
interface MapInstance {
  setOptions(options: Record<string, unknown>): void;
  fitBounds(bounds: Bounds, padding: number): void;
  panTo(position: LatLng): void;
  getZoom(): number | undefined;
  setZoom(zoom: number): void;
  addListener(event: string, callback: () => void): Listener;
}
interface Overlay {
  onAdd(): void;
  draw(): void;
  onRemove(): void;
  setMap(map: MapInstance | null): void;
  getPanes(): { overlayMouseTarget: HTMLElement } | null;
  getProjection(): { fromLatLngToDivPixel(position: object): { x: number; y: number } | null };
}
export interface MapsSdk {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => MapInstance;
  LatLng: new (lat: number, lng: number) => object;
  OverlayView: {
    new (): Overlay;
    preventMapHitsAndGesturesFrom(element: HTMLElement): void;
  };
  event: {
    clearInstanceListeners(instance: object): void;
    trigger(instance: object, event: string): void;
  };
}

type MapsWindow = Window & {
  google?: { maps?: MapsSdk };
  __queuelessMapsLoaded?: () => void;
  gm_authFailure?: () => void;
};
const authListeners = new Set<() => void>();
let load: Promise<MapsSdk> | undefined;
let loadedKey: string | undefined;
let authFailed = false;

export function onMapsAuthFailure(listener: () => void) {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

/** One script per page. Only the deliberately public, restricted browser key belongs here. */
export function loadGoogleMaps(browserApiKey: string): Promise<MapsSdk> {
  if (authFailed) return Promise.reject(new Error("The map could not be loaded."));
  if (load)
    return loadedKey === browserApiKey
      ? load
      : Promise.reject(new Error("Map configuration changed. Reload the page."));
  loadedKey = browserApiKey;
  load = new Promise((resolve, reject) => {
    const host = window as MapsWindow;
    const previousAuthFailure = host.gm_authFailure;
    let settled = false;
    const finish = (sdk?: MapsSdk) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (sdk && !authFailed) resolve(sdk);
      else reject(new Error("The map could not be loaded."));
    };
    host.gm_authFailure = () => {
      authFailed = true;
      finish();
      authListeners.forEach((listener) => listener());
      try {
        previousAuthFailure?.();
      } catch {
        /* Never expose external error details. */
      }
    };
    const timer = setTimeout(() => finish(), 20_000);
    if (host.google?.maps?.Map && host.google.maps.OverlayView) {
      finish(host.google.maps);
      return;
    }
    host.__queuelessMapsLoaded = () => finish(host.google?.maps);
    const script = document.createElement("script");
    const url = new URL("https://maps.googleapis.com/maps/api/js");
    url.searchParams.set("key", browserApiKey);
    url.searchParams.set("v", "quarterly");
    url.searchParams.set("loading", "async");
    url.searchParams.set("callback", "__queuelessMapsLoaded");
    script.src = url.href;
    script.async = true;
    script.referrerPolicy = "strict-origin-when-cross-origin";
    script.onerror = () => finish();
    document.head.append(script);
  });
  return load;
}

// Google JSON map styles require sRGB colors; these echo the existing six accent tokens.
const accents: Record<Accent, { light: string; dark: string }> = {
  blue: { light: "#2965b0", dark: "#80b8fa" },
  emerald: { light: "#197951", dark: "#73d5a5" },
  orange: { light: "#ad571b", dark: "#f2b174" },
  purple: { light: "#8140b1", dark: "#c49aee" },
  pink: { light: "#b33e78", dark: "#f09fca" },
  teal: { light: "#16777e", dark: "#7cd0d8" },
};
export function roadmapStyles(dark: boolean, accent: Accent) {
  const color = accents[accent][dark ? "dark" : "light"];
  return [
    { elementType: "geometry", stylers: [{ color: dark ? "#202735" : "#f5f3ec" }] },
    { elementType: "labels.text.fill", stylers: [{ color: dark ? "#edf0f5" : "#283345" }] },
    { elementType: "labels.text.stroke", stylers: [{ color: dark ? "#202735" : "#ffffff" }] },
    {
      featureType: "road",
      elementType: "geometry",
      stylers: [{ color: dark ? "#424c5c" : "#ffffff" }],
    },
    { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color }] },
    { featureType: "poi", elementType: "labels.text.fill", stylers: [{ color }] },
    {
      featureType: "poi.park",
      elementType: "geometry",
      stylers: [{ color: dark ? "#253d36" : "#dfebde" }],
    },
    {
      featureType: "water",
      elementType: "geometry",
      stylers: [{ color: dark ? "#172f49" : "#cce2f3" }],
    },
  ];
}

export interface MapView {
  appearance: MapAppearance;
  dark: boolean;
  accent: Accent;
  businesses: Business[];
  selectedId: string | null;
}

/** Google OverlayView pins support inline road styling without a cloud Map ID. */
export class BusinessMap {
  private readonly map: MapInstance;
  private pins: { business: Business; overlay: Overlay; button: HTMLButtonElement }[] = [];
  private businesses: Business[] | undefined;
  private selection: string | null = null;
  private styleIdentity = "";
  private fitListener: Listener | undefined;

  constructor(
    private readonly sdk: MapsSdk,
    element: HTMLElement,
    view: MapView,
    private readonly onSelect: (id: string) => void,
  ) {
    this.map = new sdk.Map(element, {
      center: {
        lat: (REGION.bounds.north + REGION.bounds.south) / 2,
        lng: (REGION.bounds.east + REGION.bounds.west) / 2,
      },
      zoom: 11,
      renderingType: "RASTER",
      mapTypeId: view.appearance === "satellite" ? "hybrid" : "roadmap",
      styles: view.appearance === "satellite" ? [] : roadmapStyles(view.dark, view.accent),
      restriction: { latLngBounds: REGION.bounds, strictBounds: true },
      clickableIcons: false,
      mapTypeControl: false,
      streetViewControl: false,
      gestureHandling: "cooperative",
      fullscreenControl: true,
      zoomControl: true,
    });
    this.update(view);
  }

  update(view: MapView) {
    const identity = `${view.appearance}:${view.dark}:${view.accent}`;
    if (identity !== this.styleIdentity) {
      this.styleIdentity = identity;
      this.map.setOptions({
        mapTypeId: view.appearance === "satellite" ? "hybrid" : "roadmap",
        styles: view.appearance === "satellite" ? [] : roadmapStyles(view.dark, view.accent),
      });
    }
    if (this.businesses !== view.businesses) {
      this.businesses = view.businesses;
      this.removePins();
      // Defense in depth: never place a result outside the same provisional search bounds.
      const businesses = view.businesses.filter(
        (b) =>
          Number.isFinite(b.location.lat) &&
          Number.isFinite(b.location.lng) &&
          isWithinRegion(b.location.lat, b.location.lng),
      );
      this.pins = businesses.map((business) => this.createPin(business));
      this.fitListener?.remove();
      if (businesses.length === 1) {
        this.map.panTo(businesses[0]!.location);
        this.map.setZoom(16);
      } else {
        const bounds = businesses.length
          ? {
              north: Math.max(...businesses.map((b) => b.location.lat)),
              south: Math.min(...businesses.map((b) => b.location.lat)),
              east: Math.max(...businesses.map((b) => b.location.lng)),
              west: Math.min(...businesses.map((b) => b.location.lng)),
            }
          : REGION.bounds;
        this.fitListener = this.map.addListener("idle", () => {
          this.fitListener?.remove();
          if ((this.map.getZoom() ?? 0) > 16) this.map.setZoom(16);
        });
        this.map.fitBounds(bounds, 32);
      }
    }
    for (const { business, button } of this.pins) {
      const selected = business.id === view.selectedId;
      button.setAttribute("aria-pressed", String(selected));
      button.style.zIndex = selected ? "2" : "1";
      button.style.outline = selected ? "3px solid var(--foreground)" : "none";
      if (selected && this.selection !== view.selectedId) this.map.panTo(business.location);
    }
    this.selection = view.selectedId;
  }

  private createPin(business: Business) {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "absolute grid size-10 -translate-x-1/2 -translate-y-full place-items-center rounded-full border-2 border-white bg-primary font-semibold text-primary-foreground shadow-md focus-visible:ring-4 focus-visible:ring-ring";
    button.textContent = "●";
    button.title = business.name;
    button.setAttribute("aria-label", `${business.name}. Wait unknown. Select business`);
    button.onclick = () => this.onSelect(business.id);
    this.sdk.OverlayView.preventMapHitsAndGesturesFrom(button);
    const overlay = new this.sdk.OverlayView();
    overlay.onAdd = () => overlay.getPanes()?.overlayMouseTarget.append(button);
    overlay.draw = () => {
      const point = overlay
        .getProjection()
        .fromLatLngToDivPixel(new this.sdk.LatLng(business.location.lat, business.location.lng));
      if (point) {
        button.style.left = `${point.x}px`;
        button.style.top = `${point.y}px`;
      }
    };
    overlay.onRemove = () => button.remove();
    overlay.setMap(this.map);
    return { business, button, overlay };
  }

  resize() {
    this.sdk.event.trigger(this.map, "resize");
  }
  private removePins() {
    for (const { overlay, button } of this.pins) {
      button.onclick = null;
      overlay.setMap(null);
      this.sdk.event.clearInstanceListeners(overlay);
    }
    this.pins = [];
  }
  destroy() {
    this.removePins();
    this.fitListener?.remove();
    this.sdk.event.clearInstanceListeners(this.map);
  }
}
