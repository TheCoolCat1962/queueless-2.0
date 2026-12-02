import "@tanstack/react-start/server-only";

export type PlacesFailureCategory =
  | "configuration_missing"
  | "runtime_configuration"
  | "request_validation"
  | "local_rate_limit"
  | "authentication"
  | "api_restriction"
  | "api_disabled"
  | "billing"
  | "quota"
  | "invalid_request"
  | "permission_denied"
  | "redirect"
  | "upstream"
  | "invalid_response"
  | "network_or_runtime"
  | "timeout"
  | "server_function";

const googleStatuses = [
  "CANCELLED",
  "UNKNOWN",
  "INVALID_ARGUMENT",
  "DEADLINE_EXCEEDED",
  "NOT_FOUND",
  "ALREADY_EXISTS",
  "PERMISSION_DENIED",
  "UNAUTHENTICATED",
  "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION",
  "ABORTED",
  "OUT_OF_RANGE",
  "UNIMPLEMENTED",
  "INTERNAL",
  "UNAVAILABLE",
  "DATA_LOSS",
] as const;

const reasonCategories = {
  API_KEY_INVALID: "authentication",
  API_KEY_EXPIRED: "authentication",
  API_KEY_NOT_FOUND: "authentication",
  API_KEY_SERVICE_BLOCKED: "api_restriction",
  API_KEY_HTTP_REFERRER_BLOCKED: "api_restriction",
  API_KEY_IP_ADDRESS_BLOCKED: "api_restriction",
  API_KEY_ANDROID_APP_BLOCKED: "api_restriction",
  API_KEY_IOS_APP_BLOCKED: "api_restriction",
  SERVICE_DISABLED: "api_disabled",
  BILLING_DISABLED: "billing",
  RATE_LIMIT_EXCEEDED: "quota",
  QUOTA_EXCEEDED: "quota",
  DAILY_LIMIT_EXCEEDED: "quota",
} as const satisfies Record<string, PlacesFailureCategory>;

type GoogleStatus = (typeof googleStatuses)[number];
type GoogleReason = keyof typeof reasonCategories;

export interface PlacesDiagnostic {
  category: PlacesFailureCategory;
  stage: "configuration" | "validation" | "limit" | "fetch" | "response" | "server_function";
  /** Null means no upstream HTTP response was received. */
  upstreamStatus: number | null;
  googleStatus?: GoogleStatus;
  googleReason?: GoogleReason;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Copy only known enums. Never retain messages, metadata, headers, or arbitrary strings. */
export function safeGoogleErrorInfo(
  body: unknown,
): Pick<PlacesDiagnostic, "googleStatus" | "googleReason"> {
  const error = object(object(body)?.["error"]);
  if (!error) return {};
  const info: Pick<PlacesDiagnostic, "googleStatus" | "googleReason"> = {};
  const status = error["status"];
  if (typeof status === "string" && (googleStatuses as readonly string[]).includes(status)) {
    info.googleStatus = status as GoogleStatus;
  }
  const details = error["details"];
  if (Array.isArray(details)) {
    for (const value of details) {
      const detail = object(value);
      const reason = detail?.["reason"];
      if (
        detail?.["@type"] === "type.googleapis.com/google.rpc.ErrorInfo" &&
        typeof reason === "string" &&
        Object.hasOwn(reasonCategories, reason)
      ) {
        info.googleReason = reason as GoogleReason;
        break;
      }
    }
  }
  return info;
}

export function classifyGoogleFailure(
  status: number,
  info: Pick<PlacesDiagnostic, "googleStatus" | "googleReason">,
): PlacesFailureCategory {
  if (status >= 300 && status < 400) return "redirect";
  if (info.googleReason) return reasonCategories[info.googleReason];
  if (status === 401 || info.googleStatus === "UNAUTHENTICATED") return "authentication";
  if (status === 429 || info.googleStatus === "RESOURCE_EXHAUSTED") return "quota";
  if (status === 403 || info.googleStatus === "PERMISSION_DENIED") return "permission_denied";
  if (info.googleStatus === "INVALID_ARGUMENT" || (status >= 400 && status < 500)) {
    return "invalid_request";
  }
  return "upstream";
}

/** Server console only. Callers must construct this fixed, allowlisted DTO. */
export function reportPlacesDiagnostic(diagnostic: PlacesDiagnostic): void {
  console.warn("[Queueless Places]", diagnostic);
}
