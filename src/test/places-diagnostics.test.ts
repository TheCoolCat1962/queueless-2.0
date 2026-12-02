import { describe, expect, it } from "vitest";
import { safeGoogleErrorInfo } from "@/lib/data/places-diagnostics.server";

describe("allowlisted Google error information", () => {
  it("copies only recognized enums from the typed ErrorInfo detail", () => {
    expect(
      safeGoogleErrorInfo({
        error: {
          status: "PERMISSION_DENIED",
          message: "synthetic private provider message",
          details: [
            { "@type": "unrecognized.detail", reason: "API_KEY_INVALID" },
            {
              "@type": "type.googleapis.com/google.rpc.ErrorInfo",
              reason: "SERVICE_DISABLED",
              domain: "synthetic-private-domain",
              metadata: { credential: "synthetic-private-credential" },
            },
          ],
        },
        headers: { "X-Synthetic-Private": "synthetic-private-credential" },
      }),
    ).toEqual({ googleStatus: "PERMISSION_DENIED", googleReason: "SERVICE_DISABLED" });
  });

  it.each(["private arbitrary reason", "toString", "constructor", "__proto__"])(
    "rejects the non-allowlisted status and reason %s",
    (unrecognized) => {
      expect(
        safeGoogleErrorInfo({
          error: {
            status: unrecognized,
            message: "synthetic private error message",
            details: [
              { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: unrecognized },
            ],
          },
        }),
      ).toEqual({});
    },
  );

  it.each([null, undefined, [], "synthetic provider text", {}, { error: [] }, { error: null }])(
    "ignores malformed or absent error data %j",
    (body) => {
      expect(safeGoogleErrorInfo(body)).toEqual({});
    },
  );
});
