/** 予想の一覧（下から出るシートの中身） */
import { h } from "../dom";
import { formatGap } from "../format";
import type { Api, RemoteDoc } from "../remote";
import { listSaves, removeSave, type Saved } from "../saves";
import { decode, recalculate } from "../scenario";
import { storage } from "../store";
import { newId, type Sync } from "../sync";
import type { Data } from "../types";
import { buildRace } from "./raceData";

export interface SavesContext {
  data: Data;
  api: Api;
  sync: Sync;
  open: (doc: RemoteDoc) => void;
  createNew: () => void;
}

const REFRESH_MS = 30000;

export const dateTime = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** 一覧で予想を見分けるための、上位2校 */
export function summary(data: Data, text: string): string {
  const scenario = decode(data, text);
  if (!scenario) return "読み取れません";
  recalculate(data, scenario);
  const race = buildRace(data, scenario);
  if (!race) return "未入力の区間あり";
  const [first, second] = race.overall.filter((r) => r.rank != null);
  const short = (id: string): string => data.teams.find((t) => t.id === id)!.short;
  return `優勝 ${short(first!.teamId)}・2位 ${short(second!.teamId)}（${formatGap(second!.value - first!.value)}）`;
}

export function renderSaves(root: HTMLElement, ctx: SavesContext): () => void {
  const message = h("p", { class: "muted", role: "status" });
  const list = h("div", {}, h("p", { class: "muted" }, "読み込み中…"));
  const before = h("div", {});
  const failed = (error: unknown): void => {
    message.textContent = error instanceof Error ? error.message : "通信できませんでした";
  };

  let shown = "";
  async function load(): Promise<void> {
    try {
      const { saves, deleted } = await ctx.api.list();
      message.textContent = "";
      const key = JSON.stringify([saves.map((s) => [s.id, s.version]), deleted, ctx.sync.doc?.id]);
      if (key === shown) return;
      shown = key;
      const trash = h(
        "details",
        {},
        h("summary", {}, `削除した予想（7日以内）${deleted.length}件`),
        h("ul", { class: "saves" }, ...deleted.map((d) => h(
          "li",
          {},
          h("span", { class: "who" }, h("b", {}, d.name), h("small", {}, `${dateTime(d.deletedAt)} に削除`)),
          h("button", { onclick: () => void ctx.api.undelete(d.id).then(load).catch(failed) }, "元に戻す"),
        ))),
      );
      list.replaceChildren(
        saves.length
          ? h("ul", { class: "saves" }, ...saves.map((s) => {
              const current = s.id === ctx.sync.doc?.id;
              return h(
                "li",
                {},
                h(
                  "button",
                  { class: "pick-doc", "aria-current": String(current), onclick: () => ctx.open(s) },
                  h("b", {}, current ? `✓ ${s.name}` : s.name),
                  h("span", {}, summary(ctx.data, s.data)),
                  h("small", {}, `${dateTime(s.updatedAt)} 更新`),
                ),
              );
            }))
          : h("p", { class: "muted" }, "まだありません。何か変えると自動で保存されます。"),
        ...(deleted.length ? [trash] : []),
      );
    } catch (error) {
      failed(error);
      if (!shown) list.replaceChildren(h("button", { onclick: () => void load() }, "もう一度読み込む"));
    }
  }

  // 以前この端末だけに保存した予想は、一覧へ移せる
  function drawBefore(): void {
    const saves = listSaves(storage);
    if (!saves.length) {
      before.replaceChildren();
      return;
    }
    const move = async (saved: Saved): Promise<void> => {
      try {
        await ctx.api.put({ id: newId(), name: saved.name, data: saved.data, base: 0, device: ctx.sync.device, snapshot: false });
        removeSave(storage, saved.name);
        drawBefore();
        await load();
      } catch (error) {
        failed(error);
        drawBefore();
      }
    };
    before.replaceChildren(
      h("h3", {}, "この端末に残っている予想"),
      h("p", { class: "muted" }, "「移す」を押すと上の一覧に入り、サイトを開いた人も見られます。"),
      h("ul", { class: "saves" }, ...saves.map((s) => h(
        "li",
        {},
        h("span", { class: "who" }, h("b", {}, s.name), h("small", {}, dateTime(s.savedAt))),
        h("button", {
          onclick: (event: Event) => {
            (event.currentTarget as HTMLButtonElement).disabled = true;
            void move(s);
          },
        }, "移す"),
      ))),
    );
  }

  root.replaceChildren(
    h("button", { class: "wide", onclick: ctx.createNew }, "＋ 最初の配置から新しく作る"),
    h("p", { class: "muted" }, "保存した予想は、サイトを開いた人も見られます。"),
    message,
    list,
    before,
  );
  drawBefore();
  void load();
  const timer = setInterval(() => void load(), REFRESH_MS);
  return () => clearInterval(timer);
}
