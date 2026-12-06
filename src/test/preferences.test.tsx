import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { parsePrefs, PreferencesProvider, usePreferences } from "@/lib/preferences";
import { Route as SettingsRoute } from "@/routes/settings";

vi.mock("@/components/app/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const original = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...original,
    Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  };
});

const STORAGE_KEY = "queueless:prefs";
const defaults = { theme: "system", accent: "blue", mapAppearance: "queueless" };
const SettingsPage = SettingsRoute.options.component!;

function PreferenceState() {
  const { prefs } = usePreferences();
  return <output aria-label="Current preferences">{JSON.stringify(prefs)}</output>;
}

function renderSettings() {
  return render(
    <PreferencesProvider>
      <SettingsPage />
      <PreferenceState />
    </PreferencesProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.documentElement.removeAttribute("data-accent");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("stored preferences", () => {
  it.each([null, "", "not JSON", "null", "[]", '"dark"', "42"])(
    "uses safe defaults for absent or malformed preferences %j",
    (stored) => {
      expect(parsePrefs(stored)).toEqual(defaults);
    },
  );

  it("preserves legacy theme and accent settings while defaulting to Queueless Map", () => {
    expect(parsePrefs(JSON.stringify({ theme: "dark", accent: "teal" }))).toEqual({
      theme: "dark",
      accent: "teal",
      mapAppearance: "queueless",
    });
  });

  it.each([undefined, null, false, 1, [], {}, "unknown"])(
    "discards an invalid map appearance %j without resetting other preferences",
    (mapAppearance) => {
      expect(
        parsePrefs(JSON.stringify({ theme: "light", accent: "purple", mapAppearance })),
      ).toEqual({
        theme: "light",
        accent: "purple",
        mapAppearance: "queueless",
      });
    },
  );

  it("retains a valid map preference while independently rejecting invalid theme and accent values", () => {
    expect(
      parsePrefs(
        JSON.stringify({ theme: ["dark"], accent: { value: "teal" }, mapAppearance: "satellite" }),
      ),
    ).toEqual({
      theme: "system",
      accent: "blue",
      mapAppearance: "satellite",
    });
  });
});

describe("map appearance settings", () => {
  it("offers labeled native radio choices in a named group and defaults to Queueless Map", () => {
    renderSettings();
    const group = screen.getByRole("group", { name: "Map appearance" });
    const queueless = within(group).getByRole("radio", { name: "Queueless Map" });
    const satellite = within(group).getByRole("radio", { name: "Satellite" });

    expect(queueless).toHaveAttribute("type", "radio");
    expect(satellite).toHaveAttribute("type", "radio");
    expect(queueless).toBeChecked();
    expect(satellite).not.toBeChecked();
    expect(queueless).toHaveAccessibleDescription("Follows your theme and accent color.");
    expect(satellite).toHaveAccessibleDescription("Satellite imagery with roads and labels.");
    expect(queueless).toHaveAttribute("name", satellite.getAttribute("name"));
  });

  it("hydrates legacy settings without overwriting the stored values", () => {
    const legacy = JSON.stringify({ theme: "dark", accent: "teal" });
    localStorage.setItem(STORAGE_KEY, legacy);
    const write = vi.spyOn(Storage.prototype, "setItem");

    renderSettings();

    expect(screen.getByRole("radio", { name: "Queueless Map" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "teal" })).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-accent", "teal");
    expect(write).not.toHaveBeenCalled();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(legacy);
  });

  it("persists map changes, preserves theme and accent, and restores the choice on remount", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: "dark", accent: "pink" }));
    const first = renderSettings();

    fireEvent.click(screen.getByRole("radio", { name: "Satellite" }));

    expect(screen.getByRole("radio", { name: "Satellite" })).toBeChecked();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      theme: "dark",
      accent: "pink",
      mapAppearance: "satellite",
    });
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-accent", "pink");

    first.unmount();
    renderSettings();

    expect(screen.getByRole("radio", { name: "Satellite" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Queueless Map" }));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      theme: "dark",
      accent: "pink",
      mapAppearance: "queueless",
    });
  });

  it("keeps the map appearance when changing theme and accent", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ theme: "light", accent: "blue", mapAppearance: "satellite" }),
    );
    renderSettings();

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    fireEvent.click(screen.getByRole("radio", { name: "emerald" }));

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      theme: "dark",
      accent: "emerald",
      mapAppearance: "satellite",
    });
    expect(screen.getByRole("radio", { name: "Satellite" })).toBeChecked();
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-accent", "emerald");
  });

  it("continues using in-memory preferences if storage reads and writes throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Synthetic blocked storage", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Synthetic full storage", "QuotaExceededError");
    });

    renderSettings();
    fireEvent.click(screen.getByRole("radio", { name: "Satellite" }));
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    fireEvent.click(screen.getByRole("radio", { name: "orange" }));

    expect(screen.getByRole("radio", { name: "Satellite" })).toBeChecked();
    expect(screen.getByLabelText("Current preferences")).toHaveTextContent(
      JSON.stringify({ theme: "dark", accent: "orange", mapAppearance: "satellite" }),
    );
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-accent", "orange");
  });

  it("handles an unavailable localStorage property without breaking map selection", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Synthetic blocked storage", "SecurityError");
    });

    renderSettings();
    fireEvent.click(screen.getByRole("radio", { name: "Satellite" }));

    expect(screen.getByRole("radio", { name: "Satellite" })).toBeChecked();
  });
});
