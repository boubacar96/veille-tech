import { TouchMemory } from "../touches";

const tap = (id: string, link?: unknown) => ({ notification: { request: { identifier: id, content: { data: { link } } } } });

describe("TouchMemory", () => {
  it("opens each touched notification once, however often it is read again", () => {
    const memory = new TouchMemory();
    expect(memory.take(tap("a", "https://ex.org/1"))).toEqual({ link: "https://ex.org/1" });
    expect(memory.take(tap("a", "https://ex.org/1"))).toBeNull(); // the same last response, read after a refresh
    expect(memory.take(tap("b"))).toEqual({ link: null });
    expect(memory.take(null)).toBeNull();
  });

  it("ignores a link that is not text", () => {
    expect(new TouchMemory().take(tap("c", 42))).toEqual({ link: null });
  });
});
