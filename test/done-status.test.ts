import { describe, expect, it } from "vitest";
import { doneView } from "../web/src/done-status";

describe("done page view", () => {
  it("shows the decline advice only for status=Declined", () => {
    expect(doneView("?verificationSessionId=abc&status=Declined")).toBe("declined");
    expect(doneView("?status=declined")).toBe("declined");
  });
  it("keeps the default page for other or missing statuses", () => {
    for (const s of ["", "?status=Approved", "?status=In%20Review", "?status=", "?state=Declined", "?status=Declined2"]) {
      expect(doneView(s)).toBe("default");
    }
  });
});
