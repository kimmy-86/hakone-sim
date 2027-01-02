/** シミュレーション画面から、区間の全大学のタイムを直すシート */
import { h } from "../dom";
import { formatTime, isSectionTime, parseDigits } from "../format";
import { rememberTime } from "../saves";
import { isFixed, playerOf, shiftTimes } from "../scenario";
import { storage } from "../store";
import type { Data, Scenario, Slot } from "../types";
import { lastYearLine, playerDetail } from "./playerInfo";

/** changed は、直した内容があるときだけ閉じたあとに呼ぶ */
export function openTimeSheet(data: Data, scenario: Scenario, first: number, changed: () => void): void {
  let section = first;
  const snapshot = (): Slot[] => data.teams.map((t) => ({ ...scenario.slots[t.id]![section - 1]! }));
  let before = snapshot();
  const touched = new Set<number>();
  const checked = new Set(data.teams.map((t) => t.id));
  const opened = new Set<string>();

  const list = h("ul", { class: "edit-list" });
  const message = h("p", { class: "muted", role: "status" });
  const dialog = h("dialog", { class: "sheet", onclose: () => finish() });

  let finished = false;
  function finish(): void {
    if (finished) return;
    finished = true;
    dialog.remove();
    if (touched.size) changed();
  }

  function draw(): void {
    list.replaceChildren(
      ...data.teams.map((team) => {
        const slot = scenario.slots[team.id]![section - 1]!;
        const player = playerOf(data, team.id, slot.player);
        const check = h("input", {
          type: "checkbox",
          "aria-label": `${team.short}を一括の対象にする`,
          onchange: () => (check.checked ? checked.add(team.id) : checked.delete(team.id)),
        });
        check.checked = checked.has(team.id);
        check.disabled = isFixed(slot);
        const input = h("input", {
          class: "time",
          disabled: isFixed(slot),
          inputmode: "numeric",
          autocomplete: "off",
          value: slot.time == null ? "" : formatTime(slot.time),
          "aria-label": `${team.short}の${section}区のタイム`,
          onfocus: () => input.select(),
          oninput: () => input.classList.remove("invalid"),
          onchange: () => {
            const seconds = parseDigits(input.value);
            if (seconds == null || !isSectionTime(seconds)) {
              input.classList.add("invalid");
              message.textContent = `${team.short}: タイムを読み取れません（例 10230）`;
              return;
            }
            slot.time = seconds;
            slot.source = "manual";
            if (slot.player) rememberTime(storage, slot.player, section, seconds);
            touched.add(section);
            input.value = formatTime(seconds);
            message.textContent = "";
          },
        });
        const detail = h("div", { class: "detail" });
        const who = h(
          "button",
          {
            class: "who",
            onclick: () => {
              if (opened.has(team.id)) opened.delete(team.id);
              else opened.add(team.id);
              toggle();
            },
          },
          h("b", {}, team.short),
          h("small", {}, player?.name ?? ""),
        );
        const toggle = (): void => {
          const open = opened.has(team.id);
          who.setAttribute("aria-expanded", String(open));
          detail.hidden = !open;
          detail.replaceChildren(
            ...(open ? [playerDetail(data, scenario, team, section), lastYearLine(data, team, section)] : []),
          );
        };
        toggle();
        return h("li", { color: team.color }, h("label", { class: "check" }, check), who, input, detail);
      }),
    );
  }

  const amount = h("input", { inputmode: "numeric", value: "30", "aria-label": "一括で変える秒数" });
  const shift = (sign: 1 | -1) => () => {
    const seconds = Number(amount.value);
    if (!Number.isInteger(seconds) || seconds <= 0 || seconds > 600) {
      message.textContent = "秒数は1〜600の整数で入れてください。";
      return;
    }
    const count = shiftTimes(scenario, [...checked], section, sign * seconds);
    if (count) touched.add(section);
    message.textContent = count
      ? `${count}大学を${seconds}秒${sign < 0 ? "速く" : "遅く"}しました。`
      : data.teams.every((t) => isFixed(scenario.slots[t.id]![section - 1]!))
        ? "この区間は結果で確定しているので変えられません。"
        : "対象の大学にチェックを入れてください。";
    draw();
  };

  const checkAll = (value: boolean) => () => {
    checked.clear();
    if (value) data.teams.forEach((t) => checked.add(t.id));
    draw();
  };

  const picker = h(
    "select",
    {
      "aria-label": "直す区間",
      onchange: () => {
        section = Number(picker.value);
        before = snapshot();
        message.textContent = "";
        draw();
      },
    },
    ...data.course.sections.map((s) =>
      h("option", { value: String(s.section), ...(s.section === section ? { selected: true } : {}) }, `${s.section}区のタイム`),
    ),
  );

  dialog.append(
    h("header", { class: "sheet-head" }, picker, h("button", { class: "primary", onclick: () => { dialog.close(); finish(); } }, "反映して閉じる")),
    h(
      "div",
      { class: "sheet-top" },
      h(
        "div",
        { class: "shift" },
        h("span", {}, "チェックした大学を"),
        amount,
        h("span", {}, "秒"),
        h("button", { onclick: shift(-1) }, "速く"),
        h("button", { onclick: shift(1) }, "遅く"),
      ),
      h(
        "div",
        { class: "bulk" },
        h("button", { onclick: checkAll(true) }, "全部チェック"),
        h("button", { onclick: checkAll(false) }, "全部外す"),
        h("button", {
          onclick: () => {
            data.teams.forEach((t, i) => Object.assign(scenario.slots[t.id]![section - 1]!, before[i]));
            message.textContent = "この区間を開いたときのタイムに戻しました。";
            draw();
          },
        }, "元に戻す"),
      ),
      message,
    ),
    h("p", { class: "muted" }, "選手名をタップすると持ちタイムと過去の成績が見られます。"),
    list,
  );
  document.body.append(dialog);
  draw();
  dialog.showModal();
}
