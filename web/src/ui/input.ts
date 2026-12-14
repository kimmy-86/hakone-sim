/** 予想入力の画面 */
import { h } from "../dom";
import { formatPb, formatTime, isSectionTime, parseDigits, PB_RANGE } from "../format";
import { bestPb, effectivePb, PB_KEYS, PB_LABEL, predict } from "../predict";
import { assign, autoAssign, fill, lastRun, lastTime, missingSlots, playerOf, recalculate } from "../scenario";
import { recentTimes, rememberTime } from "../saves";
import { storage } from "../store";
import type { Data, PastRun, PbKey, Player, Scenario, Team } from "../types";

export interface InputContext {
  data: Data;
  scenario: Scenario;
  changed: () => void;
  openSimulation: () => void;
}

let selected: string | null = null;

const ordinal = (s: number): string => `${s}区`;

export function renderInput(root: HTMLElement, ctx: InputContext): void {
  const { data, scenario } = ctx;
  selected ??= data.teams[0]!.id;
  const chips = h("div", { class: "chips", role: "tablist" });
  const body = h("div", {});
  const status = h("div", { class: "status" });

  const commit = (): void => {
    ctx.changed();
    drawStatus();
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
      missing.length === 0
        ? h("button", { class: "primary", onclick: ctx.openSimulation }, "シミュレーションへ")
        : h(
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
          ),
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
    const rows: ReturnType<typeof sectionRow>[] = data.course.sections.map((section) =>
      sectionRow(team, section.section, refresh));
    const each = (action: () => void) => () => {
      action();
      refresh();
      commit();
    };
    body.replaceChildren(
      h("h2", { class: "team-name", color: team.color }, team.name, team.open ? h("small", {}, "オープン参加") : null),
      h(
        "div",
        { class: "bulk" },
        h("button", { onclick: each(() => autoAssign(data, scenario, team)) }, "仮に編成"),
        h("button", { onclick: each(() => fill(data, scenario, team, "last")) }, "昨年優先で埋める"),
        h("button", { onclick: each(() => fill(data, scenario, team, "std")) }, "全部標準"),
        h("button", { onclick: each(() => fill(data, scenario, team, "fast")) }, "全部最速"),
      ),
      ...rows.map((r) => r.element),
    );
  }

  function sectionRow(team: Team, section: number, refresh: () => void): { element: HTMLElement; update: () => void } {
    const info = data.course.sections[section - 1]!;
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
    const last = h("button", { class: "pred last", onclick: use("last") });
    const note = h("p", { class: "last-note" });
    const std = h("button", { class: "pred", onclick: use("std") });
    const fast = h("button", { class: "pred", onclick: use("fast") });

    const recent = h("div", { class: "recent" });

    function drawRecent(): void {
      const s = slot();
      const list = s.player ? recentTimes(storage, s.player, section) : [];
      recent.hidden = !list.length;
      recent.replaceChildren(
        h("small", {}, "前に入力"),
        ...list.map((seconds) =>
          h("button", {
            class: s.source === "manual" && s.time === seconds ? "on" : "",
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
      );
      input.value = s.time == null ? "" : formatTime(s.time);
      input.classList.remove("invalid");
      const run = player ? lastRun(data, player.id) : undefined;
      const same = run?.section === section;
      last.hidden = !same;
      last.classList.toggle("on", s.source === "last");
      if (same) {
        last.replaceChildren(
          h("small", {}, `昨年の${section}区${run.rank ? `（区間${run.rank}位）` : "（参考）"}`),
          formatTime(run.time),
        );
      }
      note.hidden = !run || same;
      note.textContent = run && !same ? `昨年は${run.section}区 ${formatTime(run.time)}` : "";
      for (const [button, source, label] of [[std, "std", "標準"], [fast, "fast", "最速"]] as const) {
        button.replaceChildren(h("small", {}, label), p ? formatTime(p[source]) : "—");
        button.disabled = !p;
        button.classList.toggle("on", s.source === source);
      }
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
        h("header", {}, h("strong", {}, `${section}区`), h("span", {}, `${info.from}→${info.to} ${info.km}km`)),
        h("div", { class: "slot-main" }, runner, input),
        note,
        h("div", { class: "slot-pred" }, last, std, fast),
        recent,
      ),
      update,
    };
  }

  chips.append(
    ...data.teams.map((t) =>
      h("button", { "data-team": t.id, role: "tab", color: t.color, onclick: () => select(t.id) }, t.short, h("small", {})),
    ),
  );

  const allTeams = (action: (team: Team) => void) => () => {
    for (const team of data.teams) action(team);
    drawTeam();
    commit();
  };
  root.replaceChildren(
    h("p", { class: "muted" }, "初期の区間配置は予想です。公式の区間エントリーは12月29日に発表されます。"),
    chips,
    status,
    h(
      "details",
      { class: "all-teams" },
      h("summary", {}, "全大学まとめて"),
      h(
        "div",
        { class: "bulk" },
        h("button", { onclick: allTeams((t) => autoAssign(data, scenario, t)) }, "仮に編成"),
        h("button", { onclick: allTeams((t) => fill(data, scenario, t, "last")) }, "昨年優先で埋める"),
        h("button", { onclick: allTeams((t) => fill(data, scenario, t, "std")) }, "全部標準"),
        h("button", { onclick: allTeams((t) => fill(data, scenario, t, "fast")) }, "全部最速"),
      ),
      h("p", { class: "muted" }, "「仮に編成」は空いている区間へ持ちタイムの良い順に選手を置くだけで、実際の区間配置の予想ではありません。"),
    ),
    body,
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
    const pb = effectivePb(player, scenario.overrides);
    const best = bestPb(player, data.model, scenario.overrides);
    const p = predict(player, team.name, section, data.model, scenario.overrides);
    const time = lastTime(data, player.id, section);
    const elsewhere = usedAt > 0 && !isCurrent;

    const pick = h(
      "button",
      {
        class: `pick${isCurrent || elsewhere ? "" : " primary"}`,
        disabled: isCurrent,
        onclick: () => {
          assign(data, scenario, team, section, player.id);
          changed();
          closeSheet();
        },
      },
      isCurrent ? "✓ 選択中" : elsewhere ? `${usedAt}区と入れ替え` : "この選手にする",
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
      h(
        "dl",
        { class: "pbs" },
        ...PB_KEYS.map((key) =>
          h(
            "div",
            { class: best?.key === key ? "best" : null },
            h("dt", {}, PB_LABEL[key], best?.key === key ? " ★" : "", scenario.overrides[player.id]?.[key] != null ? "（上書き）" : ""),
            h("dd", {}, pb[key] == null ? "—" : formatPb(pb[key]!)),
          ),
        ),
      ),
      runs(data.history[player.id]),
      edit,
    );
  }

  function runs(past: PastRun[] | undefined): HTMLElement {
    if (!past?.length) return h("p", { class: "muted" }, "箱根の出走記録なし（第98回以降）");
    return h(
      "ul",
      { class: "runs" },
      ...past.map((r) =>
        h(
          "li",
          { class: r.section === section ? "same" : null },
          `第${r.edition}回 ${r.section}区 ${formatTime(r.time)}${r.rank ? `（区間${r.rank}位）` : "（参考）"}`,
        ),
      ),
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
