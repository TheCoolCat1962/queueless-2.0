import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessDiscovery } from "@/components/explore/BusinessDiscovery";
import { dataService } from "@/lib/data/places-service";
import { useBusinessDiscovery } from "@/lib/data/use-business-discovery";
import type { CategoryId } from "@/lib/types";

vi.mock("@/lib/data/places-service", () => ({
  dataService: { searchBusinesses: vi.fn() },
}));

// Isolated provider fixture; never used as application or fallback data.
const business = {
  id: "google:fixture-place",
  externalId: "fixture-place",
  name: "Provider Test Cafe",
  address: "100 Test Street, New Orleans, LA",
  category: "food" as const,
  location: { lat: 29.95, lng: -90.07 },
  googleMapsUri: "https://maps.google.com/?cid=123",
  attributions: [{ provider: "Test data provider", providerUri: "https://example.com/credit" }],
};

const search = vi.mocked(dataService.searchBusinesses);
const clients: QueryClient[] = [];

function DiscoveryHarness({ query, category }: { query: string; category: CategoryId }) {
  const discovery = useBusinessDiscovery(query, category);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const activeSelectedId = discovery.businesses.some((item) => item.id === selectedId)
    ? selectedId
    : null;
  return (
    <>
      <output aria-label="Active businesses">
        {discovery.businesses.map((item) => item.id).join(",")}
      </output>
      <BusinessDiscovery
        discovery={discovery}
        selectedId={activeSelectedId}
        onSelect={setSelectedId}
      />
    </>
  );
}

function mount(query = "", category: CategoryId = "all") {
  const client = new QueryClient();
  clients.push(client);
  const view = (nextQuery: string, nextCategory: CategoryId) => (
    <QueryClientProvider client={client}>
      <DiscoveryHarness query={nextQuery} category={nextCategory} />
    </QueryClientProvider>
  );
  return { ...render(view(query, category)), client, view };
}

beforeEach(() => {
  search.mockReset();
});

afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
});

describe("business discovery", () => {
  it("shows an honest setup state without substituting businesses", async () => {
    search.mockResolvedValue({
      status: "not_connected",
      reason: "Business discovery is not configured.",
    });
    mount();

    expect(await screen.findByText("Business discovery isn't connected yet")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Business results" })).not.toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]?.[0]).toEqual({ query: "", category: "all" });
  });

  it("shows a search prompt for configured discovery without a default paid search", async () => {
    search.mockResolvedValue({ status: "ok", data: [] });
    mount();

    expect(await screen.findByText("Find local businesses")).toBeInTheDocument();
    expect(screen.queryByText("No businesses found")).not.toBeInTheDocument();
    expect(search.mock.calls[0]?.[0]).toEqual({ query: "", category: "all" });
  });

  it("renders supplied names, addresses, categories and attribution with unknown waits", async () => {
    search.mockResolvedValue({ status: "ok", data: [business] });
    mount("test cafe");

    expect(await screen.findByRole("list", { name: "Business results" })).toBeInTheDocument();
    expect(screen.getByText(business.name)).toBeInTheDocument();
    expect(screen.getByText(business.address)).toBeInTheDocument();
    expect(screen.getByText("Food & Drinks")).toBeInTheDocument();
    expect(screen.getByText("Wait unknown")).toBeInTheDocument();
    expect(screen.queryByText("~0 min")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View on Google Maps" })).toHaveAttribute(
      "href",
      business.googleMapsUri,
    );
    expect(screen.getByRole("link", { name: "Test data provider" })).toHaveAttribute(
      "href",
      "https://example.com/credit",
    );
    expect(screen.getAllByAltText("Google Maps")).toHaveLength(2);
  });

  it("debounces rapid query and category changes into one normalized search", async () => {
    search.mockResolvedValue({ status: "ok", data: [] });
    const { rerender, view } = mount();
    await screen.findByText("Find local businesses");

    rerender(view("c", "all"));
    rerender(view("ca", "food"));
    rerender(view("  test    cafe ", "food"));
    expect(search).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    expect(search.mock.calls[1]?.[0]).toEqual({ query: "test cafe", category: "food" });
    expect(search.mock.calls[1]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each(["ab", "x".repeat(121)])("does not request invalid input %j", async (query) => {
    mount(query);
    expect(screen.getByText("Search local businesses")).toBeInTheDocument();
    expect(search).not.toHaveBeenCalled();
  });

  it("distinguishes a genuine empty response from setup being unavailable", async () => {
    search.mockResolvedValue({ status: "ok", data: [] });
    mount("no matches");

    expect(await screen.findByText("No businesses found")).toBeInTheDocument();
    expect(screen.queryByText("Business discovery isn't connected yet")).not.toBeInTheDocument();
  });

  it("shows provider errors and retries only when the user asks", async () => {
    search.mockResolvedValueOnce({ status: "error", message: "Search is temporarily limited." });
    search.mockResolvedValueOnce({ status: "ok", data: [business] });
    mount("test cafe");

    expect(await screen.findByRole("alert")).toHaveTextContent("Search is temporarily limited.");
    expect(search).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(business.name)).toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("handles a rejected transport without displaying raw error details", async () => {
    search.mockRejectedValue(new Error("internal transport details"));
    mount("test cafe");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Business search is temporarily unavailable.",
    );
    expect(screen.queryByText("internal transport details")).not.toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("discards inactive results when the search changes", async () => {
    search.mockResolvedValue({ status: "ok", data: [business] });
    const { client, rerender, view } = mount("first search");
    await screen.findByText(business.name);
    rerender(view("second search", "all"));

    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(client.getQueryData(["places", "first search", "all"])).toBeUndefined(),
    );
  });

  it("selects a business without making another discovery request", async () => {
    search.mockResolvedValue({ status: "ok", data: [business] });
    mount("test cafe");

    const button = await screen.findByRole("button", { name: business.name });
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    fireEvent(window, new Event("resize"));
    expect(search).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Active businesses")).toHaveTextContent(business.id);
  });

  it("removes stale shared results immediately while a changed search is debouncing", async () => {
    search.mockResolvedValue({ status: "ok", data: [business] });
    const { rerender, view } = mount("first search");
    const button = await screen.findByRole("button", { name: business.name });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");

    rerender(view("second search", "all"));
    expect(screen.getByLabelText("Active businesses")).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: business.name })).not.toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  });

  it("shares only finite in-area results with both the list and map view state", async () => {
    search.mockResolvedValue({
      status: "ok",
      data: [
        business,
        {
          ...business,
          id: "outside",
          name: "Outside fixture",
          location: { lat: 30.4755, lng: -90.1009 },
        },
        {
          ...business,
          id: "invalid",
          name: "Invalid fixture",
          location: { lat: NaN, lng: -90.07 },
        },
      ],
    });
    mount("test cafe");

    expect(await screen.findByRole("button", { name: business.name })).toBeInTheDocument();
    expect(screen.getByLabelText("Active businesses").textContent).toBe(business.id);
    expect(screen.queryByText("Outside fixture")).not.toBeInTheDocument();
    expect(screen.queryByText("Invalid fixture")).not.toBeInTheDocument();
  });

  it("clears shared results after a provider error without retaining the last success", async () => {
    search.mockResolvedValueOnce({ status: "ok", data: [business] });
    search.mockResolvedValueOnce({ status: "error", message: "Provider unavailable." });
    const { rerender, view } = mount("first search");
    await screen.findByRole("button", { name: business.name });

    rerender(view("second search", "all"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Provider unavailable.");
    expect(screen.getByLabelText("Active businesses")).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: business.name })).not.toBeInTheDocument();
  });
});
