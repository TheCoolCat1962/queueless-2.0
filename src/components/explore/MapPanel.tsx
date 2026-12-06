import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle, MapPinOff } from "lucide-react";
import { dataService } from "@/lib/data/places-service";
import {
  BusinessMap,
  loadGoogleMaps,
  onMapsAuthFailure,
  type MapView,
} from "@/lib/maps/google-maps";
import { usePreferences } from "@/lib/preferences";
import type { Business } from "@/lib/types";

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
const subscribeTheme = (listener: () => void) => {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};

interface MapPanelProps {
  businesses: Business[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  className?: string;
}

export function MapPanel({ businesses, selectedId, onSelect, className = "" }: MapPanelProps) {
  const { prefs } = usePreferences();
  const prefersDark = useSyncExternalStore(subscribeTheme, systemDark, () => false);
  const configuration = useQuery({
    queryKey: ["map-configuration"],
    queryFn: () => dataService.getMapConfiguration(),
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const key = configuration.data?.status === "ok" ? configuration.data.data.browserApiKey : null;
  const canvas = useRef<HTMLDivElement>(null);
  const controller = useRef<BusinessMap | null>(null);
  const select = useRef(onSelect);
  const view: MapView = useMemo(
    () => ({
      appearance: prefs.mapAppearance,
      dark: prefs.theme === "dark" || (prefs.theme === "system" && prefersDark),
      accent: prefs.accent,
      businesses,
      selectedId,
    }),
    [prefs.mapAppearance, prefs.theme, prefs.accent, prefersDark, businesses, selectedId],
  );
  const latest = useRef(view);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);
  useEffect(() => {
    latest.current = view;
    controller.current?.update(view);
  }, [view]);

  useEffect(() => {
    if (!key || !canvas.current) return;
    const element = canvas.current;
    let disposed = false;
    let failed = false;
    let instance: BusinessMap | null = null;
    const fail = () => {
      if (disposed) return;
      failed = true;
      instance?.destroy();
      instance = null;
      controller.current = null;
      setPhase("error");
    };
    const unsubscribe = onMapsAuthFailure(fail);
    setPhase("loading");
    void loadGoogleMaps(key)
      .then((sdk) => {
        if (disposed || failed) return;
        instance = new BusinessMap(sdk, element, latest.current, (id) => select.current(id));
        if (failed) {
          instance.destroy();
          instance = null;
          return;
        }
        controller.current = instance;
        setPhase("ready");
      })
      .catch(fail);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => instance?.resize());
    observer?.observe(element);
    return () => {
      disposed = true;
      unsubscribe();
      observer?.disconnect();
      instance?.destroy();
      controller.current = null;
      element.replaceChildren();
    };
  }, [key]);

  const unavailable = configuration.data?.status === "not_connected";
  const failed =
    configuration.isError || configuration.data?.status === "error" || phase === "error";
  const selected = businesses.find((business) => business.id === selectedId);
  const Icon = unavailable ? MapPinOff : failed ? AlertTriangle : LoaderCircle;
  const ready = !!key && phase === "ready";

  return (
    <section
      aria-label="Map"
      className={`map-grid flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-2xl border border-border ${className}`}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-card px-3 py-2 text-xs">
        <h2 className="font-semibold">
          {prefs.mapAppearance === "satellite" ? "Satellite" : "Queueless Map"}
        </h2>
        <p className="text-muted-foreground">Provisional South Shore area</p>
      </div>
      <div className="relative min-h-[240px] flex-1">
        <div
          ref={canvas}
          aria-label="Interactive business map"
          className={`absolute inset-0 ${ready ? "" : "invisible"}`}
        />
        {!ready && (
          <div
            className="absolute inset-0 grid place-items-center p-4 text-center"
            role={failed ? "alert" : "status"}
          >
            <div className="max-w-xs rounded-xl bg-card/95 p-4 shadow-sm">
              <Icon
                className={`mx-auto size-6 text-muted-foreground ${!failed && !unavailable ? "animate-spin" : ""}`}
                aria-hidden
              />
              <p className="mt-2 font-semibold">
                {unavailable
                  ? "Map not configured yet"
                  : failed
                    ? "Couldn't load the map"
                    : "Loading map…"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {unavailable
                  ? "Interactive maps aren't connected yet. Business discovery is available below."
                  : failed
                    ? "The map is temporarily unavailable. You can still use the business list."
                    : "Connecting to Google Maps."}
              </p>
              {failed && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-2 min-h-10 rounded-lg border border-border px-3 text-sm font-medium"
                >
                  Reload map
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      <div
        className="max-h-40 shrink-0 overflow-y-auto border-t border-border bg-card p-3 text-sm"
        aria-live="polite"
      >
        {selected ? (
          <>
            <p className="break-words font-semibold">{selected.name}</p>
            <p className="break-words text-xs text-muted-foreground">{selected.address}</p>
            <p className="mt-1 font-medium text-status-unknown">Wait unknown</p>
            {selected.attributions?.map((attribution, index) => (
              <p
                key={`${attribution.provider}-${index}`}
                className="mt-1 break-words text-xs text-muted-foreground"
              >
                {attribution.providerUri ? (
                  <a
                    href={attribution.providerUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    {attribution.provider}
                  </a>
                ) : (
                  attribution.provider
                )}
              </p>
            ))}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            {businesses.length
              ? "Select a business from the map or list. Waits are unknown without community reports."
              : "Search for businesses to show matching places on the map."}
          </p>
        )}
      </div>
    </section>
  );
}
