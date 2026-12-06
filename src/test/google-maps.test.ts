import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapsSdk, MapView } from "@/lib/maps/google-maps";
import { REGION } from "@/lib/region";
import type { Business, LatLng } from "@/lib/types";

const BROWSER_KEY = "synthetic-public-browser-key";
type MapsHost = Window & {
  google?: { maps?: MapsSdk };
  __queuelessMapsLoaded?: () => void;
  gm_authFailure?: () => void;
};
const host = window as MapsHost;
let maps: typeof import("@/lib/maps/google-maps");

function fakeSdk() {
  const instances: FakeMap[] = [];
  const overlays: FakeOverlay[] = [];
  class FakeMap {
    readonly pane = document.createElement("div");
    readonly listeners = new Map<string, Set<() => void>>();
    zoom = 11;
    setOptions = vi.fn();
    fitBounds = vi.fn();
    panTo = vi.fn();
    getZoom = vi.fn(() => this.zoom);
    setZoom = vi.fn((zoom: number) => {
      this.zoom = zoom;
    });
    addListener = vi.fn((event: string, listener: () => void) => {
      const callbacks = this.listeners.get(event) ?? new Set();
      callbacks.add(listener);
      this.listeners.set(event, callbacks);
      return {
        remove: vi.fn(() => {
          callbacks.delete(listener);
        }),
      };
    });
    constructor(
      readonly element: HTMLElement,
      readonly options: Record<string, unknown>,
    ) {
      instances.push(this);
      element.append(this.pane);
    }
    fire(event: string) {
      this.listeners.get(event)?.forEach((listener) => listener());
    }
  }
  class FakeLatLng {
    constructor(
      readonly lat: number,
      readonly lng: number,
    ) {}
  }
  class FakeOverlay {
    static preventMapHitsAndGesturesFrom = vi.fn();
    private map: FakeMap | null = null;
    onAdd = () => {};
    draw = () => {};
    onRemove = () => {};
    setMap = vi.fn((map: FakeMap | null) => {
      this.map = map;
      if (map) {
        this.onAdd();
        this.draw();
      } else this.onRemove();
    });
    getPanes() {
      return this.map ? { overlayMouseTarget: this.map.pane } : null;
    }
    getProjection() {
      return { fromLatLngToDivPixel: (_position: object) => ({ x: 121, y: 87 }) };
    }
    constructor() {
      overlays.push(this);
    }
  }
  const sdk: MapsSdk = {
    Map: FakeMap,
    LatLng: FakeLatLng,
    OverlayView: FakeOverlay,
    event: {
      clearInstanceListeners: vi.fn((instance: object) => {
        if (instance instanceof FakeMap) instance.listeners.clear();
      }),
      trigger: vi.fn(),
    },
  };
  return { sdk, instances, overlays };
}

function mapScript() {
  return document.head.querySelector<HTMLScriptElement>(
    'script[src^="https://maps.googleapis.com/maps/api/js"]',
  )!;
}

// Synthetic businesses are confined to tests and passed explicitly to the map.
function business(id: string, location: LatLng = { lat: 29.9511, lng: -90.0715 }): Business {
  return {
    id,
    name: `Synthetic ${id}`,
    category: "food",
    address: "Synthetic test address",
    location,
  };
}

function view(businesses: Business[] = []): MapView {
  return { appearance: "queueless", dark: false, accent: "blue", businesses, selectedId: null };
}

beforeEach(async () => {
  vi.resetModules();
  maps = await import("@/lib/maps/google-maps");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete host.google;
  delete host.__queuelessMapsLoaded;
  delete host.gm_authFailure;
  document.head
    .querySelectorAll('script[src^="https://maps.googleapis.com/maps/api/js"]')
    .forEach((script) => script.remove());
  document.body.replaceChildren();
});

describe("Maps JavaScript loader", () => {
  it("shares a single load and requests only the Maps SDK, with no Places library or Map ID", async () => {
    const { sdk } = fakeSdk();
    const first = maps.loadGoogleMaps(BROWSER_KEY);
    const second = maps.loadGoogleMaps(BROWSER_KEY);
    expect(first).toBe(second);
    const script = mapScript();
    const url = new URL(script.src);
    expect(url.origin + url.pathname).toBe("https://maps.googleapis.com/maps/api/js");
    expect(url.searchParams.get("key")).toBe(BROWSER_KEY);
    expect(url.searchParams.get("libraries")).toBeNull();
    expect(url.searchParams.get("map_ids")).toBeNull();
    expect(url.searchParams.get("loading")).toBe("async");
    expect(script.async).toBe(true);
    expect(script.referrerPolicy).toBe("strict-origin-when-cross-origin");
    expect(
      document.head.querySelectorAll('script[src^="https://maps.googleapis.com/maps/api/js"]'),
    ).toHaveLength(1);

    host.google = { maps: sdk };
    host.__queuelessMapsLoaded?.();

    await expect(first).resolves.toBe(sdk);
    await expect(second).resolves.toBe(sdk);
    expect(maps.loadGoogleMaps(BROWSER_KEY)).toBe(first);
  });

  it("uses an already available SDK without adding a script", async () => {
    const { sdk } = fakeSdk();
    host.google = { maps: sdk };
    await expect(maps.loadGoogleMaps(BROWSER_KEY)).resolves.toBe(sdk);
    expect(mapScript()).toBeNull();
  });

  it("rejects a second key without adding another script or exposing either key in the error", async () => {
    const loading = maps.loadGoogleMaps(BROWSER_KEY);
    await expect(maps.loadGoogleMaps("another-synthetic-key")).rejects.toThrow(
      "Map configuration changed. Reload the page.",
    );
    expect(
      document.head.querySelectorAll('script[src^="https://maps.googleapis.com/maps/api/js"]'),
    ).toHaveLength(1);
    const { sdk } = fakeSdk();
    host.google = { maps: sdk };
    host.__queuelessMapsLoaded?.();
    await expect(loading).resolves.toBe(sdk);
  });

  it("fails safely on a script network error and does not automatically inject retries", async () => {
    const loading = maps.loadGoogleMaps(BROWSER_KEY);
    const rejected = expect(loading).rejects.toThrow("The map could not be loaded.");
    mapScript().dispatchEvent(new Event("error"));
    await rejected;
    await expect(maps.loadGoogleMaps(BROWSER_KEY)).rejects.toThrow("The map could not be loaded.");
    expect(
      document.head.querySelectorAll('script[src^="https://maps.googleapis.com/maps/api/js"]'),
    ).toHaveLength(1);
  });

  it("fails safely if the SDK callback arrives without a usable SDK", async () => {
    const loading = maps.loadGoogleMaps(BROWSER_KEY);
    const rejected = expect(loading).rejects.toThrow("The map could not be loaded.");
    host.__queuelessMapsLoaded?.();
    await rejected;
  });

  it("times out rather than keeping a failed load pending indefinitely", async () => {
    vi.useFakeTimers();
    const loading = maps.loadGoogleMaps(BROWSER_KEY);
    const rejected = expect(loading).rejects.toThrow("The map could not be loaded.");
    await vi.advanceTimersByTimeAsync(20_000);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("contains authentication callback errors, notifies subscribers, and rejects pending loads", async () => {
    host.gm_authFailure = vi.fn(() => {
      throw new Error("Synthetic private external error");
    });
    const listener = vi.fn();
    const unsubscribe = maps.onMapsAuthFailure(listener);
    const loading = maps.loadGoogleMaps(BROWSER_KEY);
    const rejected = expect(loading).rejects.toThrow("The map could not be loaded.");
    expect(() => host.gm_authFailure?.()).not.toThrow();
    await rejected;
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    host.gm_authFailure?.();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("rejects future mounts after authentication fails even if the SDK load already succeeded", async () => {
    const { sdk } = fakeSdk();
    host.google = { maps: sdk };
    await maps.loadGoogleMaps(BROWSER_KEY);
    const listener = vi.fn();
    maps.onMapsAuthFailure(listener);
    host.gm_authFailure?.();

    expect(listener).toHaveBeenCalledTimes(1);
    await expect(maps.loadGoogleMaps(BROWSER_KEY)).rejects.toThrow("The map could not be loaded.");
    expect(mapScript()).toBeNull();
  });
});

describe("business map", () => {
  it("restricts the viewport to the existing region and never invents pins for an empty result", () => {
    const { sdk, instances, overlays } = fakeSdk();
    const canvas = document.createElement("div");
    const controller = new maps.BusinessMap(sdk, canvas, view(), vi.fn());
    expect(instances).toHaveLength(1);
    expect(instances[0]?.options).toMatchObject({
      restriction: { latLngBounds: REGION.bounds, strictBounds: true },
      renderingType: "RASTER",
      mapTypeId: "roadmap",
      clickableIcons: false,
      mapTypeControl: false,
    });
    expect(instances[0]?.fitBounds).toHaveBeenCalledWith(REGION.bounds, 32);
    expect(overlays).toHaveLength(0);
    expect(canvas.querySelectorAll("button")).toHaveLength(0);
    controller.destroy();
  });

  it("pins only supplied, finite, in-region businesses, including the boundary and excluding Covington", () => {
    const { sdk, instances, overlays } = fakeSdk();
    const canvas = document.createElement("div");
    const businesses = [
      business("inside"),
      business("boundary", { lat: REGION.bounds.north, lng: REGION.bounds.east }),
      business("covington", { lat: 30.4755, lng: -90.1009 }),
      business("nonfinite", { lat: NaN, lng: -90.07 }),
      business("infinite", { lat: 29.95, lng: Infinity }),
      business("west", { lat: 29.95, lng: REGION.bounds.west - 0.01 }),
    ];
    const controller = new maps.BusinessMap(sdk, canvas, view(businesses), vi.fn());
    expect(overlays).toHaveLength(2);
    expect([...canvas.querySelectorAll("button")].map((pin) => pin.title)).toEqual([
      "Synthetic inside",
      "Synthetic boundary",
    ]);
    expect(instances[0]?.fitBounds).toHaveBeenCalledWith(
      { north: REGION.bounds.north, south: 29.9511, east: REGION.bounds.east, west: -90.0715 },
      32,
    );
    expect(canvas.querySelector("button")?.style.left).toBe("121px");
    expect(canvas.querySelector("button")?.style.top).toBe("87px");
    controller.destroy();
  });

  it("selects a pin through the callback and pans only when the controlled selection changes", () => {
    const { sdk, instances } = fakeSdk();
    const canvas = document.createElement("div");
    const businesses = [business("first"), business("second", { lat: 29.97, lng: -90.08 })];
    const onSelect = vi.fn();
    const initial = view(businesses);
    const controller = new maps.BusinessMap(sdk, canvas, initial, onSelect);
    const pins = canvas.querySelectorAll("button");
    pins[1]?.click();
    expect(onSelect).toHaveBeenCalledWith("second");
    controller.update({ ...initial, selectedId: "second" });
    expect(pins[0]).toHaveAttribute("aria-pressed", "false");
    expect(pins[1]).toHaveAttribute("aria-pressed", "true");
    expect(instances[0]?.panTo).toHaveBeenCalledExactlyOnceWith(businesses[1]?.location);
    controller.update({ ...initial, selectedId: "second", accent: "pink" });
    expect(instances[0]?.panTo).toHaveBeenCalledTimes(1);
    controller.update({ ...initial, selectedId: "first" });
    expect(instances[0]?.panTo).toHaveBeenLastCalledWith(businesses[0]?.location);
    controller.destroy();
  });

  it("updates light/dark accent styles and satellite hybrid mode without creating another map or pins", () => {
    const { sdk, instances, overlays } = fakeSdk();
    const canvas = document.createElement("div");
    const initial = view([business("first")]);
    const controller = new maps.BusinessMap(sdk, canvas, initial, vi.fn());
    const light = instances[0]?.setOptions.mock.lastCall?.[0];
    controller.update({ ...initial, dark: true, accent: "teal" });
    const dark = instances[0]?.setOptions.mock.lastCall?.[0];
    expect(dark).toMatchObject({ mapTypeId: "roadmap" });
    expect(dark).not.toEqual(light);
    controller.update({ ...initial, appearance: "satellite" });
    expect(instances[0]?.setOptions).toHaveBeenLastCalledWith({ mapTypeId: "hybrid", styles: [] });
    controller.update({ ...initial, accent: "purple" });
    expect(instances[0]?.setOptions.mock.lastCall?.[0]).toMatchObject({ mapTypeId: "roadmap" });
    expect(instances).toHaveLength(1);
    expect(overlays).toHaveLength(1);
    controller.destroy();
  });

  it("uses Google-compatible sRGB colors for every existing accent in both themes", () => {
    for (const accent of ["blue", "emerald", "orange", "purple", "pink", "teal"] as const) {
      const light = maps.roadmapStyles(false, accent);
      const dark = maps.roadmapStyles(true, accent);
      expect(light).not.toEqual(dark);
      for (const style of [...light, ...dark]) {
        for (const styler of style.stylers) expect(styler.color).toMatch(/^#[\da-f]{6}$/i);
      }
    }
  });

  it("bounds a single-result zoom and caps fitBounds zoom after idle", () => {
    const single = fakeSdk();
    const one = business("one");
    const controller = new maps.BusinessMap(
      single.sdk,
      document.createElement("div"),
      view([one]),
      vi.fn(),
    );
    expect(single.instances[0]?.panTo).toHaveBeenCalledWith(one.location);
    expect(single.instances[0]?.setZoom).toHaveBeenCalledWith(16);
    controller.destroy();

    const multiple = fakeSdk();
    const another = new maps.BusinessMap(
      multiple.sdk,
      document.createElement("div"),
      view([one, business("two")]),
      vi.fn(),
    );
    multiple.instances[0]!.zoom = 19;
    multiple.instances[0]?.fire("idle");
    expect(multiple.instances[0]?.setZoom).toHaveBeenCalledWith(16);
    expect(multiple.instances[0]?.listeners.get("idle")?.size).toBe(0);
    another.destroy();
  });

  it("treats business names as text and removes obsolete pins, click handlers, and map listeners", () => {
    const { sdk, instances, overlays } = fakeSdk();
    const canvas = document.createElement("div");
    document.body.append(canvas);
    const onSelect = vi.fn();
    const unsafeName = '<img src=x onerror="alert(1)"><script>synthetic</script>';
    const first = { ...business("first"), name: unsafeName };
    const controller = new maps.BusinessMap(
      sdk,
      canvas,
      view([first, business("second")]),
      onSelect,
    );
    const oldPins = [...canvas.querySelectorAll("button")];
    expect(oldPins[0]?.title).toBe(unsafeName);
    expect(oldPins[0]?.getAttribute("aria-label")).toBe(
      `${unsafeName}. Wait unknown. Select business`,
    );
    expect(canvas.querySelector("img, script")).toBeNull();

    controller.update(view([business("replacement")]));

    expect(canvas.querySelectorAll("button")).toHaveLength(1);
    expect(oldPins.every((pin) => !pin.isConnected && pin.onclick === null)).toBe(true);
    oldPins[0]?.click();
    expect(onSelect).not.toHaveBeenCalled();
    expect(overlays[0]?.setMap).toHaveBeenLastCalledWith(null);
    expect(overlays[1]?.setMap).toHaveBeenLastCalledWith(null);
    controller.resize();
    expect(sdk.event.trigger).toHaveBeenCalledWith(instances[0], "resize");
    controller.destroy();
    expect(canvas.querySelectorAll("button")).toHaveLength(0);
    expect(overlays[2]?.setMap).toHaveBeenLastCalledWith(null);
    expect(sdk.event.clearInstanceListeners).toHaveBeenCalledWith(instances[0]);
    expect(instances[0]?.listeners.get("idle")).toBeUndefined();
  });
});
