/** 画面の上に出す「いま開いている予想」の帯 */
import { h } from "../dom";
import type { Sync } from "../sync";

export interface DocActions {
  publish: () => void;
  menu: () => void;
  edit: () => void;
  copy: () => void;
  /** 競合: 保存先の内容を読み込む */
  reload: () => void;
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
  const label = (text: string, sub: string, down = false): HTMLElement =>
    h("span", { class: "doc-name" }, h("b", {}, text), h("small", { class: down ? "down" : "" }, sub));

  if (!doc) {
    bar.replaceChildren(
      label("下書き", "まだ公開していません"),
      button("名前を付けて公開", actions.publish, "primary"),
    );
    return;
  }
  if (!doc.editable) {
    bar.replaceChildren(
      label(doc.name, doc.dirty ? "見るだけ・変更は未保存" : "見るだけ"),
      button("この予想を編集", actions.edit, "primary"),
      button("コピー", actions.copy),
    );
    return;
  }
  if (sync.status === "conflict") {
    bar.replaceChildren(
      label(doc.name, "ほかで更新されています", true),
      button("読み込む", actions.reload, "primary"),
      button("別名で残す", actions.copy),
    );
    return;
  }
  const state = sync.status === "saving" ? "保存中…"
    : sync.status === "pending" ? "まもなく保存します"
    : sync.status === "error" ? `保存できません: ${sync.error}`
    : `✓ 保存済み${sync.savedAt ? ` ${clockTime(sync.savedAt)}` : ""}`;
  bar.replaceChildren(
    h(
      "button",
      { class: "doc-menu", "aria-label": `${doc.name}の操作`, onclick: actions.menu },
      label(`${doc.name} ▾`, state, sync.status === "error"),
    ),
    ...(sync.status === "error" ? [button("再試行", actions.retry)] : []),
  );
}
