import type { Business, CategoryId, Favorite, WaitReport } from "../types";
import { searchBusinesses } from "./places-search-fn";
import { getMapConfiguration as getMapConfigurationRpc } from "./maps-config-fn";

export type ServiceResult<T> =
  | { status: "ok"; data: T }
  | { status: "not_connected"; reason: string }
  | { status: "error"; message: string };

export interface MapConfiguration {
  /** Public in the browser; must be restricted to approved referrers and Maps JavaScript API. */
  browserApiKey: string;
}

/** The UI depends only on this interface. Swap the implementation to connect real data. */
export interface PlacesDataService {
  readonly connected: boolean;
  searchBusinesses(
    q: { query: string; category: CategoryId },
    options?: { signal?: AbortSignal },
  ): Promise<ServiceResult<Business[]>>;
  getRecentReports(): Promise<ServiceResult<WaitReport[]>>;
  getFavorites(): Promise<ServiceResult<Favorite[]>>;
  getMapConfiguration(): Promise<ServiceResult<MapConfiguration>>;
}

const NOT_CONNECTED = "Real business data is not connected yet.";

/** Phase 1 implementation: returns honest "not connected" states. No fake data. */
export const notConnectedService: PlacesDataService = {
  connected: false,
  async searchBusinesses() {
    return { status: "not_connected", reason: NOT_CONNECTED };
  },
  async getRecentReports() {
    return { status: "not_connected", reason: "Wait reporting is not connected yet." };
  },
  async getFavorites() {
    return { status: "not_connected", reason: "Accounts and favorites are not connected yet." };
  },
  async getMapConfiguration() {
    return { status: "not_connected", reason: "Interactive maps are not connected yet." };
  },
};

let discoveryConnected = false;

/** Google handles discovery only; reporting, accounts, and favorites remain unconnected. */
export const dataService: PlacesDataService = {
  ...notConnectedService,
  get connected() {
    return discoveryConnected;
  },
  async searchBusinesses(q, options) {
    try {
      const result = await searchBusinesses({
        data: q,
        ...(options?.signal ? { signal: options.signal } : {}),
      });
      discoveryConnected = result.status !== "not_connected";
      return result;
    } catch (error) {
      if (options?.signal?.aborted) throw error;
      return {
        status: "error",
        message: "Business search is temporarily unavailable. Try again shortly.",
      };
    }
  },
  async getMapConfiguration() {
    try {
      return await getMapConfigurationRpc();
    } catch {
      return {
        status: "error",
        message: "The map is temporarily unavailable. Try again shortly.",
      };
    }
  },
};
