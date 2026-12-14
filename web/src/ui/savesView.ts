/** 名前を付けて保存する画面 */
import { SHARED_URL } from "../config";
import { h } from "../dom";
import { listShared, postShared } from "../remote";
import { cleanName, listSaves, NAME_MAX, putSave, removeSave, type Saved } from "../saves";
import { decode, encode, HASH_PREFIX } from "../scenario";
import { storage } from "../store";
import type { Data, Scenario } from "../types";

const PASS_KEY = "hakone103:pass";

export interface SavesContext {
  data: Data;
  scenario: Scenario;
  open: (scenario: Scenario, name: string) => void;
}

const date = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export function renderSaves(root: HTMLElement, ctx: SavesContext): void {
  const message = h("p", { class: "muted", role: "status" });
  const name = h("input", { maxlength: String(NAME_MAX), placeholder: "例 青学が勝つ版", "aria-label": "シナリオの名前" });
  const local = h("div", {});
  const shared = h("div", {});

  const current = (): Saved | null => {
    const label = cleanName(name.value);
    if (!label) {
      message.textContent = "先にシナリオの名前を入れてください。";
      name.focus();
      return null;
    }
    return { name: label, savedAt: new Date().toISOString(), data: encode(ctx.scenario) };
  };

  const openSaved = (saved: Saved): void => {
    const scenario = decode(ctx.data, saved.data);
    if (scenario) ctx.open(scenario, saved.name);
    else message.textContent = "このシナリオは読み取れませんでした。";
  };

  function item(saved: Saved, ...extra: HTMLElement[]): HTMLElement {
    return h(
      "li",
      {},
      h("span", { class: "who" }, h("b", {}, saved.name), h("small", {}, date(saved.savedAt))),
      h("button", { onclick: () => openSaved(saved) }, "開く"),
      h("button", {
        onclick: async () => {
          const url = `${location.origin}${location.pathname}${HASH_PREFIX}${saved.data}`;
          try {
            await navigator.clipboard.writeText(url);
            message.textContent = `「${saved.name}」の共有リンクをコピーしました。`;
          } catch {
            prompt("このリンクをコピーしてください", url);
          }
        },
      }, "リンク"),
      ...extra,
    );
  }

  function drawLocal(): void {
    const saves = listSaves(storage);
    local.replaceChildren(
      saves.length
        ? h("ul", { class: "saves" }, ...saves.map((s) => item(s, h("button", {
            "aria-label": `${s.name}を削除`,
            onclick: () => {
              if (!confirm(`「${s.name}」を削除しますか？`)) return;
              removeSave(storage, s.name);
              drawLocal();
            },
          }, "削除"))))
        : h("p", { class: "muted" }, "まだありません。"),
    );
  }

  async function drawShared(): Promise<void> {
    if (!SHARED_URL) {
      shared.replaceChildren(h("p", { class: "muted" }, "「みんなの保存」はまだ設定されていません。共有するときは「リンク」を送ってください。"));
      return;
    }
    const pass = storage.get(PASS_KEY) ?? "";
    const input = h("input", { placeholder: "合言葉", value: pass, "aria-label": "合言葉" });
    const load = h("button", { onclick: () => { storage.set(PASS_KEY, input.value.trim()); void drawShared(); } }, "一覧を見る");
    const header = h("div", { class: "row" }, input, load);
    if (!pass) {
      shared.replaceChildren(header);
      return;
    }
    shared.replaceChildren(header, h("p", { class: "muted" }, "読み込み中…"));
    try {
      const saves = await listShared(SHARED_URL, pass);
      shared.replaceChildren(
        header,
        saves.length ? h("ul", { class: "saves" }, ...saves.map((s) => item(s))) : h("p", { class: "muted" }, "まだありません。"),
      );
    } catch (error) {
      shared.replaceChildren(header, h("p", { class: "down" }, error instanceof Error ? error.message : "読み込めませんでした"));
    }
  }

  const saveLocal = h("button", {
    class: "primary",
    onclick: () => {
      const saved = current();
      if (!saved) return;
      if (listSaves(storage).some((s) => s.name === saved.name) && !confirm(`「${saved.name}」を上書きしますか？`)) return;
      putSave(storage, saved);
      message.textContent = `「${saved.name}」を保存しました。`;
      drawLocal();
    },
  }, "この端末に保存");

  const saveShared = h("button", {
    disabled: !SHARED_URL,
    onclick: async () => {
      const saved = current();
      if (!saved) return;
      const pass = storage.get(PASS_KEY) ?? "";
      if (!pass) {
        message.textContent = "先に下の「みんなの保存」で合言葉を入れてください。";
        return;
      }
      saveShared.disabled = true;
      try {
        await postShared(SHARED_URL, pass, saved.name, saved.data);
        message.textContent = `「${saved.name}」をみんなの保存に追加しました。`;
        await drawShared();
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : "保存できませんでした";
      }
      saveShared.disabled = false;
    },
  }, "みんなに公開して保存");

  root.replaceChildren(
    h("h2", {}, "いまの予想を保存"),
    name,
    h("div", { class: "bulk" }, saveLocal, saveShared),
    message,
    h("h2", {}, "この端末の保存"),
    local,
    h("h2", {}, "みんなの保存"),
    shared,
  );
  drawLocal();
  void drawShared();
}
