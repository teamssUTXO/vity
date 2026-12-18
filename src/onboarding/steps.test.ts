import { describe, expect, it } from "vitest";
import { STEPS, landing } from "./steps";

const at = (id: string) => STEPS.findIndex((s) => s.id === id);

describe("the guide's steps", () => {
  it("passes the bar step when the bar is turned off, going on or back", () => {
    const off = { bar: false };
    expect(STEPS[landing(at("start"), at("bar"), off)].id).toBe("stop");
    expect(STEPS[landing(at("stop"), at("bar"), off)].id).toBe("start");
  });

  it("keeps the bar step when the bar shows", () => {
    expect(STEPS[landing(at("start"), at("bar"), { bar: true })].id).toBe("bar");
  });
});
