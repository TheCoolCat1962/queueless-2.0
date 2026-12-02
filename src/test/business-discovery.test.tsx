import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessDiscovery } from "@/components/explore/BusinessDiscovery";
import { dataService } from "@/lib/data/places-service";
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

function mount(query = "", category: CategoryId = "all") {
  const client = new QueryClient();
  clients.push(client);
  const view = (nextQuery: string, nextCategory: CategoryId) => (
    <QueryClientProvider client={client}>
      <BusinessDiscovery query={nextQuery} category={nextCategory} />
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
});
