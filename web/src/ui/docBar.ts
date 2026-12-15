/** 画面の上に出す「いま開いている予想」の帯。色と言葉で状態を示す */
import { h } from "../dom";
import type { Sync } from "../sync";

export interface DocActions {
  /** 予想の一覧を開く */
  list: () => void;
  publish: () => void;
  duplicate: () => void;
  menu: () => void;
  edit: () => void;
  /** 競合: 保存先の内容を読み込む */
  reload: () => void;
  /** 競合: 手元の内容を別の予想にする */
  keepAsCopy: () => void;
  retry: () => void;
}

export const clockTime = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export function drawDocBar(bar: HTMLElement, sync: Sync, actions: DocActions): void {
  const doc = sync.doc;
  const button = (label: string, onclick: () => void, className = ""): HTMLElement =>
    h("button", { class: className, onclick }, label);
  const show = (state: "draft" | "ok" | "locked" | "error", name: string, sub: string, ...buttons: HTMLElement[]): void => {
    bar.dataset.state = state;
    bar.replaceChildren(
      h(
        "button",
        { class: "doc-switch", "aria-label": `${name}（予想の一覧を開く）`, onclick: actions.list },
        h("span", { class: "doc-name" }, h("b", {}, `${name} ▾`), h("small", { role: "status" }, sub)),
      ),
      ...buttons,
    );
  };
  const more = (): HTMLElement => h("button", { "aria-label": "この予想の操作", onclick: actions.menu }, "⋯");

  if (!doc) {
    show("draft", "新しい予想", "変えると自動で保存します", button("保存", actions.publish, "primary"));
  } else if (!doc.editable) {
    show("locked", doc.name, "🔒 見るだけ（変更できません）",
      button("複製", actions.duplicate), button("編集する", actions.edit, "primary"));
  } else if (sync.status === "conflict") {
    show("error", doc.name, "⚠ ほかで更新されています",
      button("読み込む", actions.reload, "primary"), button("別名で残す", actions.keepAsCopy));
  } else if (sync.status === "error") {
    show("error", doc.name, `⚠ 保存できません: ${sync.error}`, button("再試行", actions.retry, "primary"), more());
  } else {
    const state = sync.status === "saving" ? "保存中…"
      : sync.status === "pending" ? "まもなく保存します"
      : `✓ 保存済み${sync.savedAt ? ` ${clockTime(sync.savedAt)}` : ""}`;
    show("ok", doc.name, state, button("複製", actions.duplicate), more());
  }
}
