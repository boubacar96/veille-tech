import { applyOps, emptyMarks, mergeServer, Queue, type Op, type Storage } from "../sync";

const A = "https://ex.org/a";
const entry = { title: "Faille", link: A };

function memory(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => { data.set(key, value); },
    removeItem: async (key) => { data.delete(key); },
  };
}

const op = (kind: Op["kind"], on: boolean, at: string, link = A): Op =>
  ({ kind, link, on, at, ...(kind === "saved" && on ? { entry } : {}) });

test("applyOps last writer wins", () => {
  const ops = [op("saved", true, "2026-12-08T10:00:00Z"), op("saved", false, "2026-12-08T09:00:00Z"),
    op("treated", true, "2026-12-08T08:00:00Z"), op("read", true, "2026-12-08T08:00:00Z")];
  const marks = applyOps(emptyMarks(), ops);
  expect(marks.saved).toEqual([{ link: A, at: "2026-12-08T10:00:00Z", entry }]);
  expect(marks.treated).toEqual([A]);
  expect(marks.read).toEqual([A]);
  const undone = applyOps(marks, [op("treated", false, "2026-12-08T11:00:00Z"), op("saved", false, "2026-12-08T11:00:00Z")]);
  expect(undone.treated).toEqual([]);
  expect(undone.saved).toEqual([]);
  expect(marks.treated).toEqual([A]); // the original is untouched
  const older = applyOps(marks, [op("saved", false, "2026-12-08T09:30:00Z")]);
  expect(older.saved).toHaveLength(1); // an older gesture does not undo a newer favourite
});

test("mergeServer keeps pending", () => {
  const server = { saved: [], read: [], treated: [A] };
  const merged = mergeServer(server, [op("saved", true, "2026-12-08T10:00:00Z"), op("treated", false, "2026-12-08T10:00:00Z")]);
  expect(merged.saved.map((s) => s.link)).toEqual([A]);
  expect(merged.treated).toEqual([]);
  // favourite removed elsewhere, then added again offline here: the phone's later gesture shows
  const elsewhere = { saved: [], read: [], treated: [] };
  expect(mergeServer(elsewhere, [op("saved", true, "2026-12-08T12:00:00Z")]).saved).toHaveLength(1);
});

test("queue survives failed flush", async () => {
  const storage = memory();
  const queue = new Queue(storage);
  await queue.load();
  await queue.adopt("https://veille.example.org");
  await queue.push(op("read", true, "2026-12-08T10:00:00Z"));
  await queue.push(op("treated", true, "2026-12-08T10:01:00Z"));
  await expect(queue.flush(async () => { throw new Error("hors ligne"); })).rejects.toThrow("hors ligne");
  expect(queue.ops).toHaveLength(2);
  const again = new Queue(storage);
  await again.load();
  expect(again.ops).toHaveLength(2); // still there after the app restarts
  const sent: Op[][] = [];
  const result = await again.flush(async (ops) => {
    sent.push(ops);
    await again.push(op("saved", true, "2026-12-08T10:02:00Z")); // a gesture made while sending
    return { saved: [], read: [A], treated: [A] };
  });
  expect(sent[0]).toHaveLength(2);
  expect(result?.read).toEqual([A]);
  expect(again.ops.map((o) => o.kind)).toEqual(["saved"]);
  expect(await new Queue(storage).flush(async () => emptyMarks())).toBeNull(); // nothing loaded, nothing sent
});

test("queue adopt other server drops", async () => {
  const storage = memory();
  const queue = new Queue(storage);
  await queue.load();
  expect(await queue.adopt("https://veille.example.org")).toBe(0);
  await queue.push(op("read", true, "2026-12-08T10:00:00Z"));
  expect(await queue.adopt("https://veille.example.org")).toBe(0);
  expect(queue.ops).toHaveLength(1);
  expect(await queue.adopt("https://autre.example.org")).toBe(1);
  expect(queue.ops).toHaveLength(0);
  expect(queue.owner).toBe("https://autre.example.org");
  const reloaded = new Queue(storage);
  await reloaded.load();
  expect(reloaded.owner).toBe("https://autre.example.org");
});

test("queue tells which gestures a server change would drop, before dropping them", async () => {
  const queue = new Queue(memory());
  expect(queue.wouldDrop("https://veille.example.org")).toBe(0);
  await queue.adopt("https://veille.example.org");
  await queue.push(op("read", true, "2026-12-08T10:00:00Z"));
  expect(queue.wouldDrop("https://veille.example.org")).toBe(0);
  expect(queue.wouldDrop("https://autre.example.org")).toBe(1);
  expect(queue.ops).toHaveLength(1);
});

test("queue clear forgets the gestures but keeps the server", async () => {
  const storage = memory();
  const queue = new Queue(storage);
  await queue.adopt("https://veille.example.org");
  await queue.push(op("read", true, "2026-12-08T10:00:00Z"));
  await queue.clear();
  const reloaded = new Queue(storage);
  await reloaded.load();
  expect(reloaded.ops).toEqual([]);
  expect(reloaded.owner).toBe("https://veille.example.org");
});
