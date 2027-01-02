/** 予想入力の画面 */
import { h } from "../dom";
import { formatPb, formatTime, isSectionTime, parseDigits, PB_RANGE } from "../format";
import { bestPb, PB_KEYS, PB_LABEL, predict } from "../predict";
import { applyOfficial, applyResults, assign, autoAssign, fill, ineligible, isFixed, lastRun, lastTime, missingSlots, playerOf, recalculate } from "../scenario";
import { recentTimes, rememberTime } from "../saves";
import { storage } from "../store";
import type { Data, PbKey, Player, Scenario, Team } from "../types";
import { lastYearLine, pastRuns, pbList, playerDetail } from "./playerInfo";
import { sheet } from "./sheets";

export interface InputContext {
  data: Data;
  scenario: Scenario;
  changed: () => void;
  /** 見るだけ。入力欄やボタンを出さない */
  locked: boolean;
  /** 公式の区間エントリーを、予想の複製に反映する。見るだけでも使える */
  official: () => void;
  /** 往路の結果を、予想の複製に反映する */
  results: () => void;
}

let selected: string | null = null;

const ordinal = (s: number): string => `${s}区`;

export function renderInput(root: HTMLElement, ctx: InputContext): void {
  const { data, scenario } = ctx;
  selected ??= data.teams[0]!.id;
  const chips = h("div", { class: "chips", role: "tablist" });
  const body = h("div", {});
  const status = h("div", { class: "status" });
  let redrawApply = (): void => {};

  const commit = (): void => {
    ctx.changed();
    drawStatus();
    redrawApply();
  };

  function drawStatus(): void {
    const missing = missingSlots(data, scenario);
    const done = new Map(missing.map((m) => [m.team.id, 10 - m.sections.length]));
    chips.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      const count = done.get(b.dataset.team!) ?? 10;
      b.querySelector("small")!.textContent = count === 10 ? "✓" : `${count}/10`;
      b.setAttribute("aria-selected", String(b.dataset.team === selected));
      b.classList.toggle("done", count === 10);
    });
    status.replaceChildren(
      ...(missing.length === 0
        ? []
        : [h(
            "details",
            {},
            h("summary", {}, `未入力 ${missing.reduce((n, m) => n + m.sections.length, 0)} 区間（タップで一覧）`),
            h(
              "ul",
              {},
              ...missing.map((m) =>
                h(
                  "li",
                  {},
                  h(
                    "button",
                    { class: "link", onclick: () => select(m.team.id) },
                    `${m.team.short}: ${m.sections.length === 10 ? "全区間" : m.sections.map(ordinal).join("・")}`,
                  ),
                ),
              ),
            ),
          )]),
    );
  }

  function select(teamId: string): void {
    selected = teamId;
    drawTeam();
    drawStatus();
    chips.querySelector(`[data-team="${teamId}"]`)?.scrollIntoView({ inline: "center", block: "nearest" });
  }

  function drawTeam(): void {
    const team = data.teams.find((t) => t.id === selected)!;
    const refresh = (): void => rows.forEach((r) => r.update());
    const rows = data.course.sections.map((section) =>
      ctx.locked || isFixed(scenario.slots[team.id]![section.section - 1]!)
        ? readRow(team, section.section)
        : sectionRow(team, section.section, refresh));
    body.replaceChildren(
      h(
        "div",
        { class: "team-head" },
        h("h2", { class: "team-name", color: team.color }, team.name, team.open ? h("small", {}, "オープン参加") : null),
        ctx.locked ? null : h("button", { onclick: () => openBulk(team) }, "まとめて入力"),
      ),
      ...rows.map((r) => r.element),
    );
  }

  /** 1大学または全大学の区間をまとめて埋める */
  function openBulk(team: Team): void {
    const actions: [string, (t: Team) => void][] = [
      ["仮に編成", (t) => autoAssign(data, scenario, t)],
      ["昨年優先で埋める", (t) => fill(data, scenario, t, "last")],
      ["全部標準", (t) => fill(data, scenario, t, "std")],
      ["全部最速", (t) => fill(data, scenario, t, "fast")],
    ];
    const group = (teams: Team[]): HTMLElement =>
      h("div", { class: "bulk" }, ...actions.map(([label, action]) =>
        h("button", {
          onclick: () => {
            teams.forEach(action);
            close();
            drawTeam();
            commit();
          },
        }, label)));
    const { close } = sheet(
      "まとめて入力",
      h("h3", {}, `${team.short}の10区間`),
      group([team]),
      h("h3", {}, "全大学"),
      group(data.teams),
      h("p", { class: "muted" }, "「仮に編成」は空いている区間へ持ちタイムの良い順に選手を置くだけで、実際の区間配置の予想ではありません。"),
    );
  }

  const heading = (section: number): HTMLElement => {
    const info = data.course.sections[section - 1]!;
    return h("header", {}, h("strong", {}, `${section}区`), h("span", {}, `${info.from}→${info.to} ${info.km}km`));
  };
  const flat = (name: string): string => name.replace(/\s/g, "");

  /** 見るだけの区間。文字で表示し、選手の記録だけ開ける */
  function readRow(team: Team, section: number): { element: HTMLElement; update: () => void } {
    const s = scenario.slots[team.id]![section - 1]!;
    const player = playerOf(data, team.id, s.player);
    const source = { std: "標準", fast: "最速", last: "昨年", manual: "手入力", result: "結果（確定）" };
    return {
      element: h(
        "section",
        { class: "slot" },
        heading(section),
        h(
          "div",
          { class: "read-row" },
          h("span", {}, h("b", {}, player?.name ?? "未定"), player ? h("small", {}, ` ${player.grade ?? "-"}年`) : ""),
          h("strong", {}, s.source ? h("small", {}, source[s.source]) : "", s.time == null ? "—" : formatTime(s.time)),
        ),
        lastYearLine(data, team, section),
        player
          ? h("button", {
              class: "link",
              onclick: () => sheet(`${team.short} ${section}区`, playerDetail(data, scenario, team, section)),
            }, "持ちタイム・過去の記録 ›")
          : null,
      ),
      update: () => {},
    };
  }

  function sectionRow(team: Team, section: number, refresh: () => void): { element: HTMLElement; update: () => void } {
    const slot = () => scenario.slots[team.id]![section - 1]!;
    const runner = h("button", { class: "runner", onclick: () => openPicker() });
    const input = h("input", {
      class: "time",
      inputmode: "numeric",
      autocomplete: "off",
      placeholder: "例 10230",
      "aria-label": `${section}区のタイム`,
      oninput: () => input.classList.remove("invalid"),
      onfocus: () => input.select(),
      onchange: () => {
        const seconds = parseDigits(input.value);
        const s = slot();
        if (input.value.trim() === "") {
          s.time = null;
          s.source = null;
        } else if (seconds != null && isSectionTime(seconds)) {
          s.time = seconds;
          s.source = "manual";
          if (s.player) rememberTime(storage, s.player, section, seconds);
        } else {
          input.classList.add("invalid");
          return;
        }
        update();
        commit();
      },
    });
    const use = (source: "last" | "std" | "fast") => () => {
      slot().source = source;
      recalculate(data, scenario);
      update();
      commit();
    };
    const last = h("button", { onclick: use("last") });
    const std = h("button", { onclick: use("std") });
    const fast = h("button", { onclick: use("fast") });
    const manual = h("button", { onclick: () => input.focus() });
    const lastTeam = lastYearLine(data, team, section);

    const recent = h("div", { class: "recent" });

    function drawRecent(): void {
      const s = slot();
      const times = (s.player ? recentTimes(storage, s.player, section) : []).filter((t) => t !== s.time);
      recent.hidden = !times.length;
      recent.replaceChildren(
        h("small", {}, "前に入力した値"),
        ...times.map((seconds) =>
          h("button", {
            onclick: () => {
              slot().time = seconds;
              slot().source = "manual";
              update();
              commit();
            },
          }, formatTime(seconds)),
        ),
      );
    }

    function update(): void {
      drawRecent();
      const s = slot();
      const player = playerOf(data, team.id, s.player);
      const p = player && predict(player, team.name, section, data.model, scenario.overrides);
      runner.replaceChildren(
        player ? h("b", {}, player.name) : h("span", { class: "muted" }, "選手を選ぶ"),
        player ? h("small", {}, `${player.grade ?? "-"}年`) : "",
        h("span", { class: "go", "aria-hidden": "true" }, "›"),
      );
      input.value = s.time == null ? "" : formatTime(s.time);
      input.classList.remove("invalid");
      const run = player ? lastRun(data, player.id) : undefined;
      const same = run?.section === section;
      const choice = (button: HTMLButtonElement, on: boolean, label: string, time: string): void => {
        button.replaceChildren(h("small", {}, label), time);
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
      };
      last.hidden = !same;
      if (same) choice(last, s.source === "last", run.rank ? `昨年 区間${run.rank}位` : "昨年", formatTime(run.time));
      choice(std, s.source === "std", "標準", p ? formatTime(p.std) : "—");
      choice(fast, s.source === "fast", "最速", p ? formatTime(p.fast) : "—");
      choice(manual, s.source === "manual", "手入力", s.source === "manual" && s.time != null ? formatTime(s.time) : "入力");
      std.disabled = fast.disabled = !p;
      // 昨年も同じ選手なら「昨年」の選択肢と同じ内容になるので、大学の行は出さない
      const leg = data.lastYear[team.id]?.[section - 1];
      lastTeam.hidden = same && !!leg && flat(leg.runner) === flat(player!.name);
    }

    function openPicker(): void {
      openSheet(data, scenario, team, section, () => {
        refresh();
        commit();
      });
    }

    update();
    return {
      element: h(
        "section",
        { class: "slot" },
        heading(section),
        runner,
        h("label", { class: "time-row" }, h("span", {}, "タイム"), input),
        h("div", { class: "sources", role: "group", "aria-label": `${section}区のタイムの選び方` }, last, std, fast, manual),
        recent,
        lastTeam,
      ),
      update,
    };
  }

  chips.append(
    ...data.teams.map((t) =>
      h("button", { "data-team": t.id, role: "tab", color: t.color, onclick: () => select(t.id) }, t.short, h("small", {})),
    ),
  );

  /** 反映ボタン。反映しても何も変わらないときは押せない */
  const applyButtons = (): HTMLElement => {
    const button = (show: boolean, done: () => boolean, label: string, doneLabel: string, onclick: () => void) => {
      if (!show) return null;
      const off = done();
      return h("button", { class: "wide official", disabled: off, onclick }, off ? `✓ ${doneLabel}` : label);
    };
    return h(
      "div",
      {},
      button(!!data.results, () => applyResults(data, scenario).changed === 0,
        "往路の結果（1/2）を反映", "往路の結果を反映済み", ctx.results),
      button(!!Object.keys(data.official ?? {}).length, () => applyOfficial(data, scenario).changed === 0,
        "区間エントリー（12/29発表）を反映", "区間エントリー反映済み", ctx.official),
    );
  };
  let buttons = applyButtons();
  redrawApply = () => {
    const next = applyButtons();
    buttons.replaceWith(next);
    buttons = next;
  };

  root.replaceChildren(
    buttons,
    chips,
    status,
    body,
    h("p", { class: "muted" }, "初期の区間配置は予想です。公式の区間エントリー（12/29発表）は上のボタンで反映できます。"),
  );
  drawTeam();
  drawStatus();
}

/** 区間の選手を選ぶ下からのシート。選手カードを並べる */
function openSheet(
  data: Data,
  scenario: Scenario,
  team: Team,
  section: number,
  changed: () => void,
): void {
  const list = h("div", { class: "cards" });
  const dialog = h("dialog", { class: "sheet", onclose: () => dialog.remove() });
  const opened = new Set<string>();
  const x = (p: Player): number => bestPb(p, data.model, scenario.overrides)?.x ?? Infinity;
  // close イベントは描画の合間に届くので、要素はその場で取り除く
  const closeSheet = (): void => {
    dialog.close();
    dialog.remove();
  };

  const draw = (): void => {
    const slots = scenario.slots[team.id]!;
    const current = slots[section - 1]!.player;
    // いまの選手、昨年この区間を走った選手、持ちタイム順
    const order = (p: Player): number => (p.id === current ? 0 : lastTime(data, p.id, section) != null ? 1 : 2);
    const players = [...data.players[team.id]!].sort((a, b) => order(a) - order(b) || x(a) - x(b));
    list.replaceChildren(
      ...players.map((player) => {
        const usedAt = slots.findIndex((s) => s.player === player.id) + 1;
        return card(player, usedAt, player.id === current);
      }),
    );
  };

  function card(player: Player, usedAt: number, isCurrent: boolean): HTMLElement {
    const p = predict(player, team.name, section, data.model, scenario.overrides);
    const slots = scenario.slots[team.id]!;
    // 結果を反映した予想では、往路で走った選手と当日変更で外れた選手は選べない
    const out = ineligible(data, scenario, team.id).has(player.id);
    const ran = usedAt > 0 && isFixed(slots[usedAt - 1]!);
    const time = lastTime(data, player.id, section);
    const elsewhere = usedAt > 0 && !isCurrent;

    const pick = h(
      "button",
      {
        class: `pick${isCurrent || elsewhere ? "" : " primary"}`,
        disabled: isCurrent || out,
        onclick: () => {
          assign(data, scenario, team, section, player.id);
          changed();
          closeSheet();
        },
      },
      ran ? "往路で出走" : out ? "当日変更で交代" : isCurrent ? "✓ 選択中" : elsewhere ? `${usedAt}区と入れ替え` : "この選手にする",
    );

    const edit = h(
      "details",
      {
        ...(opened.has(player.id) ? { open: true } : {}),
        ontoggle: () => (edit.open ? opened.add(player.id) : opened.delete(player.id)),
      },
      h("summary", {}, "持ちタイムを修正"),
      ...PB_KEYS.map((key) => pbField(player, key)),
    );

    return h(
      "article",
      { class: `card${isCurrent ? " current" : ""}` },
      h(
        "header",
        {},
        h(
          "span",
          { class: "who" },
          h("b", {}, player.name),
          h(
            "small",
            {},
            `${player.grade ?? "-"}年${player.captain ? " 主将" : ""}${player.school ? ` ${player.school}` : ""}`
              + (usedAt ? `・${usedAt}区に起用中` : ""),
          ),
        ),
        pick,
      ),
      h(
        "p",
        { class: "times" },
        time != null ? h("strong", {}, `昨年の${section}区 ${formatTime(time)}`) : null,
        p ? h("span", {}, `予想 標準 ${formatTime(p.std)}・最速 ${formatTime(p.fast)}`) : h("span", {}, "予想なし"),
      ),
      pbList(data, scenario, player),
      pastRuns(data, player, section),
      edit,
    );
  }

  function pbField(player: Player, key: PbKey): HTMLElement {
    const value = scenario.overrides[player.id]?.[key];
    const input = h("input", {
      inputmode: "numeric",
      autocomplete: "off",
      placeholder: key === "pbHalf" ? "例 10230" : key === "pb10000" ? "例 2830" : "例 1340",
      value: value == null ? "" : formatPb(value),
      onchange: () => {
        const text = input.value.trim();
        const seconds = parsePb(text);
        const [low, high] = PB_RANGE[key];
        if (text && (seconds == null || seconds < low || seconds > high)) {
          input.classList.add("invalid");
          return;
        }
        const o = (scenario.overrides[player.id] ??= {});
        if (seconds == null) delete o[key];
        else o[key] = seconds;
        if (!Object.keys(o).length) delete scenario.overrides[player.id];
        recalculate(data, scenario);
        changed();
        draw();
      },
    });
    return h("label", { class: "pb-field" }, h("span", {}, PB_LABEL[key]), input);
  }

  dialog.append(
    h(
      "header",
      { class: "sheet-head" },
      h("strong", {}, `${team.short} ${section}区の選手`),
      h("button", { onclick: () => closeSheet() }, "閉じる"),
    ),
    h(
      "button",
      {
        class: "link",
        onclick: () => {
          assign(data, scenario, team, section, null);
          changed();
          closeSheet();
        },
      },
      "この区間を空にする",
    ),
    lastYearLine(data, team, section),
    list,
  );
  document.body.append(dialog);
  draw();
  dialog.showModal();
}

/** "1340.5" や "13:40.50" も受け付ける（小数点以下は秒の端数） */
function parsePb(text: string): number | null {
  const [whole = "", fraction] = text.split(".");
  const seconds = parseDigits(whole);
  return seconds == null ? null : seconds + (fraction ? Number(`0.${fraction.replace(/[^0-9]/g, "")}`) : 0);
}
