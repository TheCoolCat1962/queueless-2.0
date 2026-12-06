import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { ComponentProps } from "react";
import type { Business } from "@/lib/types";
import type { Prefs } from "@/lib/preferences";
import type { MapConfiguration, ServiceResult } from "@/lib/data/places-service";
import type { MapsSdk, MapView } from "@/lib/maps/google-maps";
import { MapPanel } from "@/components/explore/MapPanel";

interface MockMap {
  update: Mock<(view: MapView) => void>;
  resize: Mock<() => void>;
  destroy: Mock<() => void>;
  select: (id: string) => void;
  element: HTMLElement;
}

const mocks = vi.hoisted(() => ({
  getMapConfiguration: vi.fn<() => Promise<ServiceResult<MapConfiguration>>>(),
  loadGoogleMaps: vi.fn<(key: string) => Promise<MapsSdk>>(),
  onMapsAuthFailure: vi.fn<(listener: () => void) => () => void>(),
  construct:
    vi.fn<
      (sdk: MapsSdk, element: HTMLElement, view: MapView, select: (id: string) => void) => void
    >(),
  instances: [] as MockMap[],
  prefs: { theme: "light", accent: "blue", mapAppearance: "queueless" } as Prefs,
}));

vi.mock("@/lib/data/places-service", () => ({
  dataService: { getMapConfiguration: mocks.getMapConfiguration },
}));

vi.mock("@/lib/preferences", () => ({
  usePreferences: () => ({ prefs: mocks.prefs }),
}));

vi.mock("@/lib/maps/google-maps", () => ({
  loadGoogleMaps: mocks.loadGoogleMaps,
  onMapsAuthFailure: mocks.onMapsAuthFailure,
  BusinessMap: class implements MockMap {
    update = vi.fn<(view: MapView) => void>();
    resize = vi.fn<() => void>();
    destroy = vi.fn<() => void>();

    constructor(
      sdk: MapsSdk,
      public element: HTMLElement,
      view: MapView,
      public select: (id: string) => void,
    ) {
      mocks.instances.push(this);
      element.append(document.createElement("div"));
      mocks.construct(sdk, element, view, select);
    }
  },
}));

// Synthetic business data stays inside tests; the SDK and configuration service are mocked.
const firstBusiness: Business = {
  id: "google:synthetic-one",
  name: "Synthetic Test Bistro",
  category: "food",
  address: "Synthetic address used only by tests",
  location: { lat: 29.9511, lng: -90.0715 },
  attributions: [{ provider: "Synthetic provider", providerUri: "https://example.test/source" }],
};
const secondBusiness: Business = {
  ...firstBusiness,
  id: "google:synthetic-two",
  name: "Synthetic Test Shop",
  category: "shopping",
};
const sdk = {} as MapsSdk;
const queryClients = new Set<QueryClient>();
let authFailure: (() => void) | undefined;
let unsubscribe: Mock<() => void>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function renderPanel(initial: Partial<ComponentProps<typeof MapPanel>> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  queryClients.add(client);
  let props: ComponentProps<typeof MapPanel> = {
    businesses: [],
    selectedId: null,
    onSelect: vi.fn(),
    ...initial,
  };
  const tree = () => (
    <QueryClientProvider client={client}>
      <MapPanel {...props} />
    </QueryClientProvider>
  );
  const rendered = render(tree());
  return {
    ...rendered,
    rerenderPanel(patch: Partial<ComponentProps<typeof MapPanel>> = {}) {
      props = { ...props, ...patch };
      rendered.rerender(tree());
    },
  };
}

async function ready() {
  await waitFor(() => expect(mocks.construct).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Interactive business map")).not.toHaveClass("invisible");
  return mocks.instances[0]!;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.instances.length = 0;
  mocks.prefs = { theme: "light", accent: "blue", mapAppearance: "queueless" };
  authFailure = undefined;
  unsubscribe = vi.fn();
  mocks.getMapConfiguration.mockResolvedValue({
    status: "ok",
    data: { browserApiKey: "synthetic-restricted-browser-key" },
  });
  mocks.loadGoogleMaps.mockResolvedValue(sdk);
  mocks.onMapsAuthFailure.mockImplementation((listener) => {
    authFailure = listener;
    return unsubscribe;
  });
});

afterEach(() => {
  cleanup();
  queryClients.forEach((client) => client.clear());
  queryClients.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("map setup and failures", () => {
  it("shows an honest setup state and never loads the SDK without configuration", async () => {
    mocks.getMapConfiguration.mockResolvedValue({
      status: "not_connected",
      reason: "Synthetic missing map configuration",
    });
    renderPanel();

    expect(await screen.findByText("Map not configured yet")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Business discovery is available below");
    expect(mocks.loadGoogleMaps).not.toHaveBeenCalled();
    expect(mocks.construct).not.toHaveBeenCalled();
  });

  it("keeps the loading state through configuration and SDK loading", async () => {
    const configuration = deferred<ServiceResult<MapConfiguration>>();
    const loading = deferred<MapsSdk>();
    mocks.getMapConfiguration.mockReturnValue(configuration.promise);
    mocks.loadGoogleMaps.mockReturnValue(loading.promise);
    renderPanel();

    expect(screen.getByRole("status")).toHaveTextContent("Loading map…");
    expect(mocks.loadGoogleMaps).not.toHaveBeenCalled();
    await act(async () => {
      configuration.resolve({ status: "ok", data: { browserApiKey: "synthetic-browser-key" } });
    });
    await waitFor(() => expect(mocks.loadGoogleMaps).toHaveBeenCalledWith("synthetic-browser-key"));
    expect(screen.getByRole("status")).toHaveTextContent("Loading map…");
    expect(mocks.construct).not.toHaveBeenCalled();
    await act(async () => loading.resolve(sdk));

    await ready();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each(["returned", "rejected"])(
    "shows a safe error when configuration failure is %s",
    async (failure) => {
      if (failure === "returned") {
        mocks.getMapConfiguration.mockResolvedValue({
          status: "error",
          message: "Synthetic private provider diagnostic",
        });
      } else {
        mocks.getMapConfiguration.mockRejectedValue(new Error("Synthetic private RPC failure"));
      }
      renderPanel();

      expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the map");
      expect(screen.getByRole("button", { name: "Reload map" })).toBeInTheDocument();
      expect(screen.queryByText(/Synthetic private/)).not.toBeInTheDocument();
      expect(mocks.loadGoogleMaps).not.toHaveBeenCalled();
      expect(mocks.getMapConfiguration).toHaveBeenCalledTimes(1);
    },
  );

  it("shows an SDK loading failure without exposing details or retrying", async () => {
    mocks.loadGoogleMaps.mockRejectedValue(new Error("Synthetic private SDK diagnostic"));
    renderPanel();

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the map");
    expect(screen.queryByText(/Synthetic private/)).not.toBeInTheDocument();
    expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1);
    expect(mocks.construct).not.toHaveBeenCalled();
  });
});

describe("map view updates", () => {
  it("shows the selected business with attribution and an unknown wait", async () => {
    renderPanel({ businesses: [firstBusiness], selectedId: firstBusiness.id });
    await ready();

    const map = screen.getByRole("region", { name: "Map" });
    expect(within(map).getByText(firstBusiness.name)).toBeInTheDocument();
    expect(within(map).getByText(firstBusiness.address)).toBeInTheDocument();
    expect(within(map).getByText("Wait unknown")).toBeInTheDocument();
    expect(within(map).getByRole("link", { name: "Synthetic provider" })).toHaveAttribute(
      "href",
      "https://example.test/source",
    );
    expect(within(map).queryByText(/~?\d+ min/)).not.toBeInTheDocument();
  });

  it("updates businesses, selection, appearance, theme, and accent without creating another map", async () => {
    const panel = renderPanel({ businesses: [firstBusiness] });
    const instance = await ready();
    mocks.prefs = { theme: "dark", accent: "teal", mapAppearance: "satellite" };
    panel.rerenderPanel({ businesses: [secondBusiness], selectedId: secondBusiness.id });

    expect(instance.update).toHaveBeenLastCalledWith({
      appearance: "satellite",
      dark: true,
      accent: "teal",
      businesses: [secondBusiness],
      selectedId: secondBusiness.id,
    });
    expect(screen.getByRole("heading", { name: "Satellite" })).toBeInTheDocument();
    expect(screen.getByText(secondBusiness.name)).toBeInTheDocument();
    expect(screen.queryByText(firstBusiness.name)).not.toBeInTheDocument();
    expect(mocks.construct).toHaveBeenCalledTimes(1);
    expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1);
    expect(mocks.getMapConfiguration).toHaveBeenCalledTimes(1);
  });

  it("constructs a delayed map with the latest preferences and results", async () => {
    const loading = deferred<MapsSdk>();
    mocks.loadGoogleMaps.mockReturnValue(loading.promise);
    const panel = renderPanel({ businesses: [firstBusiness] });
    await waitFor(() => expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1));
    mocks.prefs = { theme: "dark", accent: "purple", mapAppearance: "satellite" };
    panel.rerenderPanel({ businesses: [secondBusiness], selectedId: secondBusiness.id });
    await act(async () => loading.resolve(sdk));
    await ready();

    expect(mocks.construct.mock.calls[0]?.[2]).toEqual({
      appearance: "satellite",
      dark: true,
      accent: "purple",
      businesses: [secondBusiness],
      selectedId: secondBusiness.id,
    });
  });

  it("uses the latest selection callback without replacing the map", async () => {
    const previous = vi.fn();
    const latest = vi.fn();
    const panel = renderPanel({ businesses: [firstBusiness], onSelect: previous });
    const instance = await ready();
    panel.rerenderPanel({ onSelect: latest });

    act(() => instance.select(firstBusiness.id));

    expect(latest).toHaveBeenCalledWith(firstBusiness.id);
    expect(previous).not.toHaveBeenCalled();
    expect(mocks.construct).toHaveBeenCalledTimes(1);
  });

  it("responds to system theme changes while preserving an explicit light choice", async () => {
    let dark = false;
    const listeners = new Set<() => void>();
    const media = {
      get matches() {
        return dark;
      },
      media: "(prefers-color-scheme: dark)",
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn((_event: string, listener: () => void) => listeners.add(listener)),
      removeEventListener: vi.fn((_event: string, listener: () => void) =>
        listeners.delete(listener),
      ),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList;
    vi.spyOn(window, "matchMedia").mockReturnValue(media);
    mocks.prefs = { theme: "system", accent: "blue", mapAppearance: "queueless" };
    const panel = renderPanel();
    const instance = await ready();
    expect(mocks.construct.mock.calls[0]?.[2].dark).toBe(false);

    act(() => {
      dark = true;
      listeners.forEach((listener) => listener());
    });
    expect(instance.update).toHaveBeenLastCalledWith(expect.objectContaining({ dark: true }));
    mocks.prefs = { ...mocks.prefs, theme: "light" };
    panel.rerenderPanel();
    expect(instance.update).toHaveBeenLastCalledWith(expect.objectContaining({ dark: false }));
    expect(mocks.construct).toHaveBeenCalledTimes(1);
    panel.unmount();
    expect(listeners.size).toBe(0);
  });
});

describe("map lifecycle", () => {
  it("resizes the existing map and releases resources on unmount", async () => {
    let notifyResize: ResizeObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = observe;
        disconnect = disconnect;
        unobserve = vi.fn();
        constructor(callback: ResizeObserverCallback) {
          notifyResize = callback;
        }
      },
    );
    const panel = renderPanel();
    const instance = await ready();
    expect(observe).toHaveBeenCalledWith(instance.element);

    act(() => notifyResize?.([], {} as ResizeObserver));
    expect(instance.resize).toHaveBeenCalledTimes(1);
    expect(mocks.construct).toHaveBeenCalledTimes(1);
    panel.unmount();

    expect(instance.destroy).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(instance.element.childNodes).toHaveLength(0);
  });

  it("does not create a map if unmounted before the SDK resolves", async () => {
    const loading = deferred<MapsSdk>();
    mocks.loadGoogleMaps.mockReturnValue(loading.promise);
    const panel = renderPanel();
    await waitFor(() => expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1));
    panel.unmount();
    await act(async () => loading.resolve(sdk));

    expect(mocks.construct).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("destroys an authenticated map on a later authentication failure without retrying", async () => {
    const panel = renderPanel();
    const instance = await ready();
    act(() => authFailure?.());

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the map");
    expect(instance.destroy).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Interactive business map")).toHaveClass("invisible");
    const updates = instance.update.mock.calls.length;
    panel.rerenderPanel({ businesses: [firstBusiness] });
    expect(instance.update).toHaveBeenCalledTimes(updates);
    expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1);
    expect(mocks.construct).toHaveBeenCalledTimes(1);
    panel.unmount();
    expect(instance.destroy).toHaveBeenCalledTimes(1);
  });

  it("does not construct a map when authentication fails before the SDK resolution runs", async () => {
    const loading = deferred<MapsSdk>();
    mocks.loadGoogleMaps.mockReturnValue(loading.promise);
    renderPanel();
    await waitFor(() => expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1));

    await act(async () => {
      loading.resolve(sdk);
      authFailure?.();
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the map");
    expect(mocks.construct).not.toHaveBeenCalled();
    expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1);
  });

  it("destroys a new map if authentication fails synchronously during construction", async () => {
    mocks.construct.mockImplementationOnce(() => authFailure?.());
    renderPanel();

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the map");
    expect(mocks.construct).toHaveBeenCalledTimes(1);
    expect(mocks.instances[0]?.destroy).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Interactive business map")).toHaveClass("invisible");
    expect(mocks.loadGoogleMaps).toHaveBeenCalledTimes(1);
  });
});
