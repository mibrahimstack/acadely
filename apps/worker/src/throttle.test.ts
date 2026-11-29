import { describe, expect, it } from "vitest";
import { throttle } from "./throttle";

describe("throttle", () => {
  it("drops calls inside the interval and allows the next one after it", () => {
    let t = 0;
    const calls: number[] = [];
    const f = throttle(
      1_000,
      (n: number) => calls.push(n),
      () => t,
    );
    f(1);
    t = 500;
    f(2);
    t = 1_000;
    f(3);
    expect(calls).toEqual([1, 3]);
  });
});
