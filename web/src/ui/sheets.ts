/** 下から出るシート */
import { h } from "../dom";
import { cleanName, NAME_MAX } from "../saves";

export function sheet(title: string, ...children: (Node | string)[]): { close: () => void; element: HTMLDialogElement } {
  const dialog = h("dialog", { class: "sheet", onclose: () => dialog.remove() });
  // close イベントは描画の合間に届くので、要素はその場で取り除く
  const close = (): void => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(
    h("header", { class: "sheet-head" }, h("strong", {}, title), h("button", { onclick: close }, "閉じる")),
    ...children,
  );
  document.body.append(dialog);
  dialog.showModal();
  return { close, element: dialog };
}

export function askName(title: string, initial: string, action: string, done: (name: string) => void): void {
  const input = h("input", {
    maxlength: String(NAME_MAX), placeholder: "例 中大王道パターン", value: initial, "aria-label": "予想の名前",
    enterkeyhint: "done",
  });
  const message = h("p", { class: "muted", role: "status" }, "名前と予想は、サイトを開いた人みんなが見られます。");
  const form = h(
    "form",
    {
      class: "name-form",
      onsubmit: (event: Event) => {
        event.preventDefault();
        const name = cleanName(input.value);
        if (!name) {
          message.textContent = "名前を入れてください。";
          return;
        }
        close();
        done(name);
      },
    },
    input,
    h("button", { class: "primary", type: "submit" }, action),
  );
  const { close } = sheet(title, form, message);
  input.focus();
}
