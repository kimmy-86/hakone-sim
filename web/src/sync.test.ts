import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import script from "../../gas/Code.gs?raw";
import { createApi, type Send } from "./remote";
import type { KeyValue } from "./saves";
import { Sync } from "./sync";

/** 保存先のスクリプトを、メモリ上のシートで動かす */
function backend(): { send: Send; books: Map<string, unknown[][]>; offline: boolean } {
  const books = new Map<string, unknown[][]>([["シート1", [["前の版の予想", "2026-12-14T00:00:00.000Z", "old"]]]]);
  const cell = (v: unknown) => (typeof v === "string" && v.startsWith("'") ? v.slice(1) : v);
  const sheet = (rows: unknown[][]) => ({
    getLastRow: () => rows.length,
    getRange: (row: number, _c: number, count: number, width: number) => ({
      getValues: () => rows.slice(row - 1, row - 1 + count).map((r) => r.slice(0, width)),
      setValues: (values: unknown[][]) => values.forEach((v, i) => (rows[row - 1 + i] = v.map(cell))),
    }),
    deleteRow: (row: number) => void rows.splice(row - 1, 1),
    deleteRows: (row: number, count: number) => void rows.splice(row - 1, count),
  });
  const book = {
    getSheets: () => [...books.values()].map(sheet),
    getSheetByName: (name: string) => (books.has(name) ? sheet(books.get(name)!) : null),
    insertSheet: (name: string) => {
      books.set(name, []);
      return sheet(books.get(name)!);
    },
  };
  let ids = 0;
  const doPost = new Function(
    "SpreadsheetApp", "LockService", "ContentService", "Utilities",
    `${script}; return doPost;`,
  )(
    { getActiveSpreadsheet: () => book },
    { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    { MimeType: { JSON: 1 }, createTextOutput: (t: string) => ({ setMimeType: () => t }) },
    { getUuid: () => `legacy-0000-${ids++}` },
  ) as (e: unknown) => string;
  const server = {
    books,
    offline: false,
    send: (async (body) => {
      if (server.offline) throw new Error("通信に失敗しました");
      return JSON.parse(doPost({ postData: { contents: JSON.stringify(body) } }));
    }) as Send,
  };
  return server;
}

const memory = (): KeyValue => {
  const m = new Map<string, string>();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) };
};

describe("みんなの予想の自動保存", () => {
  let server: ReturnType<typeof backend>;
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-20T09:00:00Z") });
    server = backend();
  });
  afterEach(() => vi.useRealTimers());

  const device = () => {
    const state = { data: "a" };
    const api = createApi(server.send);
    const sync = new Sync(api, memory(), () => state.data);
    const edit = (data: string) => {
      state.data = data;
      sync.changed();
    };
    return { state, sync, api, edit };
  };
  const find = async (d: ReturnType<typeof device>, name: string) => (await d.api.list()).saves.find((s) => s.name === name)!;

  it("公開すると同じ予想を上書きし続ける。手が止まると自動で送る", async () => {
    const d = device();
    await d.sync.publish("中大");
    d.edit("b");
    expect(d.sync.status).toBe("pending");
    await vi.advanceTimersByTimeAsync(3000);
    expect(d.sync.status).toBe("saved");
    expect((await find(d, "中大")).data).toBe("b");
    expect((await d.api.list()).saves).toHaveLength(2);
  });

  it("入力し続けても20秒以内に送る", async () => {
    const d = device();
    await d.sync.publish("x");
    for (let i = 0; i < 11; i++) {
      d.edit(`v${i}`);
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect((await find(d, "x")).version).toBeGreaterThan(1);
  });

  it("下書きは送らない。前の版のシートの内容は引き継ぐ", async () => {
    const d = device();
    d.edit("draft");
    await vi.advanceTimersByTimeAsync(60000);
    expect((await d.api.list()).saves.map((s) => [s.name, s.data])).toEqual([["前の版の予想", "old"]]);
  });

  it("他人の予想は編集を選ぶまで変更を受け付けない", async () => {
    const owner = device();
    await owner.sync.publish("p");
    const guest = device();
    guest.sync.open(await find(guest, "p"));
    expect(guest.sync.doc!.editable).toBe(false);
    guest.edit("guest");
    await vi.advanceTimersByTimeAsync(60000);
    expect((await find(owner, "p")).data).toBe("a");
    expect(guest.sync.doc!.dirty).toBe(false);
    guest.sync.edit();
    guest.edit("after");
    await guest.sync.flush();
    expect((await find(owner, "p")).data).toBe("after");
  });

  it("別の端末が先に書き換えていたら上書きせず知らせる", async () => {
    const owner = device();
    await owner.sync.publish("p");
    const guest = device();
    guest.sync.open(await find(guest, "p"));
    guest.sync.edit();
    guest.edit("theirs");
    await guest.sync.flush();
    owner.edit("mine");
    expect(await owner.sync.flush()).toBe(false);
    expect(owner.sync.status).toBe("conflict");
    expect((await find(guest, "p")).data).toBe("theirs");
  });

  it("変更がなければ、ほかの端末の更新を受け取る", async () => {
    const owner = device();
    await owner.sync.publish("p");
    const guest = device();
    guest.sync.open(await find(guest, "p"));
    guest.sync.edit();
    guest.edit("theirs");
    await guest.sync.flush();
    const remote = await owner.sync.check();
    expect(remote && remote !== "gone" && remote.data).toBe("theirs");
  });

  it("送れたのに返事を受け取れなくても、次の保存は競合にならない", async () => {
    const d = device();
    await d.sync.publish("p");
    d.edit("b");
    d.sync.sendNow();
    await vi.advanceTimersByTimeAsync(0);
    d.edit("c");
    expect(await d.sync.flush()).toBe(true);
    expect((await find(d, "p")).data).toBe("c");
  });

  it("通信できないときは残しておき、つながれば送る", async () => {
    const d = device();
    await d.sync.publish("p");
    server.offline = true;
    d.edit("b");
    expect(await d.sync.flush()).toBe(false);
    expect(d.sync.status).toBe("error");
    server.offline = false;
    await vi.advanceTimersByTimeAsync(30000);
    expect((await find(d, "p")).data).toBe("b");
  });

  it("10分ごとに控えを残し、7日で消す", async () => {
    const d = device();
    await d.sync.publish("p");
    const id = d.sync.doc!.id;
    const write = async (data: string, minutes: number) => {
      vi.setSystemTime(Date.now() + minutes * 60000);
      d.edit(data);
      await d.sync.flush();
    };
    await write("b", 1);
    await write("c", 1);
    await write("d", 10);
    expect((await d.api.history(id)).map((s) => s.data)).toEqual(["c", "a"]);
    await write("e", 8 * 24 * 60);
    expect((await d.api.history(id)).map((s) => s.data)).toEqual(["d"]);
  });

  it("削除した予想は7日以内なら戻せる。開いている端末は下書きになる", async () => {
    const d = device();
    await d.sync.publish("p");
    const id = d.sync.doc!.id;
    await d.api.remove(id);
    expect((await d.api.list()).deleted.map((x) => x.name)).toEqual(["p"]);
    expect(await d.sync.check()).toBe("gone");
    d.edit("b");
    await d.sync.flush();
    expect(d.sync.doc).toBeNull();
    await d.api.undelete(id);
    expect((await find(d, "p")).data).toBe("a");
  });
});
