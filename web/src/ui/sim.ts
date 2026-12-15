/** シミュレーション（中継風）の画面 */
import { h } from "../dom";
import { formatGap, formatTime } from "../format";
import {
  buildEvents, cumulativeKm, dayOf, daySections, standings, type Day, type Race, type RaceEvent,
} from "../race";
import type { Data, Scenario } from "../types";
import { courseView } from "./courseView";
import { rankText, sectionTable, table, timeTable } from "./tables";
import { openTeamSheet } from "./teamSheet";

const SPEEDS = [10, 30, 60, 120];

/** 画面を切り替えても再生位置を保つ */
const position = { day: 0 as Day, clock: 0, speed: 60, bySection: false };

export function renderSimulation(
  root: HTMLElement,
  data: Data,
  scenario: Scenario,
  race: Race,
  /** 見るだけのときは null */
  editTimes: ((section: number) => void) | null,
): () => void {
  const course = data.course;
  const km = cumulativeKm(course);
  const events = buildEvents(course, race);
  // 区間の始まりは先頭がたすきを受けた時刻。終わりは次の区間の始まり(5区と10区は全大学の到着)
  const sectionStart = (section: number): number => Math.min(...race.teams.map((t) => t.legs[section - 1]!.start));
  const lastOfDay = (section: number): boolean => section % 5 === 0;
  const sectionEnd = (section: number): number =>
    lastOfDay(section) ? race.dayEnd[dayOf(section)] : sectionStart(section + 1);
  if (position.clock > race.dayEnd[position.day]) position.clock = 0;

  let playing = false;
  let frame = 0;
  let last = 0;
  const previousRank = new Map<string, number>();
  const changedUntil = new Map<string, { until: number; up: boolean }>();

  const title = h("strong", {});
  const clockText = h("span", { class: "clock" });
  const leadText = h("span", {});
  const map = courseView(course);
  const ticker = h("ul", { class: "ticker", "aria-live": "polite" });
  const list = h("ol", { class: "standings" });
  const panel = h("div", { class: "panel" });
  const sectionList = h("ol", { class: "standings by-section" });
  let shownRanking = 0;
  const openTeam = (teamId: string): void => {
    setPlaying(false);
    openTeamSheet(data, scenario, race, teamId, shownSection, editTimes);
  };
  const tappable = (teamId: string) => ({
    role: "button",
    tabindex: "0",
    onclick: () => openTeam(teamId),
    onkeydown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openTeam(teamId);
    },
  });
  const modeButtons = ["総合順位", "区間順位"].map((label, i) =>
    h("button", {
      onclick: () => {
        position.bySection = i === 1;
        draw(false);
      },
    }, label),
  );

  let shownSection = 1;
  const edit = editTimes
    ? h("button", {
        class: "edit-times",
        onclick: () => {
          setPlaying(false);
          editTimes(shownSection);
        },
      }, "✎ タイム")
    : null;
  const play = h("button", { class: "primary" }, "再生");
  const seek = h("input", {
    type: "range", min: "0", step: "1",
    oninput: () => jump(position.day, sectionStart(shownSection) + Number(seek.value)),
  });

  const rows = new Map(
    race.teams.map((t) => {
      const rank = h("span", { class: "rank" });
      const move = h("span", { class: "move" });
      const runner = h("small", {});
      const gapTop = h("span", { class: "gap" });
      const gapPrev = h("small", {});
      const element = h(
        "li",
        { color: t.team.color, ...tappable(t.team.id) },
        rank,
        h("span", { class: "who" }, h("b", {}, t.team.short, move), runner),
        h("span", { class: "gaps" }, gapTop, gapPrev),
      );
      return [t.team.id, { element, rank, move, runner, gapTop, gapPrev }];
    }),
  );
  let shownPanel = "";
  let shownTicker = "";
  let shownRows = "";

  function draw(animate: boolean): void {
    const { day, clock } = position;
    const current = standings(course, race, day, clock);
    const lead = current.reduce((a, b) => (b.road.km > a.road.km ? b : a));
    const section = lead.road.section;
    const info = course.sections[section - 1]!;

    title.textContent = `${day === 0 ? "往路" : "復路"} ${section}区 ${info.from}→${info.to}`;
    clockText.textContent = formatTime(clock);
    leadText.textContent = `先頭 ${(lead.road.km - km[day * 5]!).toFixed(1)}km`;
    shownSection = section;
    // シークバーは表示中の区間だけ。右端で次の区間に移らないように1秒手前で止める
    const start = sectionStart(section);
    seek.max = String(Math.max(1, Math.ceil(sectionEnd(section) - start) - (lastOfDay(section) ? 0 : 1)));
    seek.value = String(Math.round(clock - start));
    seek.setAttribute("aria-label", `${section}区の再生位置`);
    edit?.setAttribute("aria-label", `${section}区のタイムを直す`);
    jumps.value = day === 1 && clock >= race.dayEnd[1] ? "11" : String(section);

    map.update(day, current, lead);

    // 順位表。並びが変わったときだけ入れ替えて、動きを付ける
    const order = current.map((s) => s.team.team.id).join(",");
    const reorder = order !== shownRows;
    const before = new Map<string, number>();
    if (reorder && animate) rows.forEach((r, id) => before.set(id, r.element.getBoundingClientRect().top));

    const now = performance.now();
    for (const s of current) {
      const id = s.team.team.id;
      const row = rows.get(id)!;
      const old = previousRank.get(id);
      if (animate && s.rank != null && old != null && old !== s.rank) {
        changedUntil.set(id, { until: now + 2500, up: s.rank < old });
      }
      if (s.rank != null) previousRank.set(id, s.rank);
      const change = changedUntil.get(id);
      const active = change && change.until > now;
      row.move.textContent = active ? (change.up ? "▲" : "▼") : "";
      row.move.className = `move ${active ? (change.up ? "up" : "down") : ""}`;
      row.rank.textContent = rankText(s.rank);
      const early = s.team.legs[s.road.section - 1]!.early;
      const km0 = s.road.km - km[day * 5]!;
      const sectionRank = race.sectionRanks[s.road.section - 1]!.find((r) => r.teamId === id)!.rank;
      row.runner.textContent = `${s.road.section}区 ${s.team.runners[s.road.section - 1]}`
        + (s.road.finished ? "（到着）" : ` ${km0.toFixed(1)}km`)
        + (early ? (s.road.section === 6 ? " 一斉" : " 繰上") : "")
        + (sectionRank == null ? "" : `・区間${sectionRank}位`);
      row.gapTop.textContent = s === current[0] ? "トップ" : formatGap(s.gapTop);
      row.gapPrev.textContent = s === current[0] ? "" : `前と ${formatGap(s.gapPrev)}`;
      row.element.classList.toggle("seed", s.rank === 10);
    }

    if (reorder) {
      list.append(...current.map((s) => rows.get(s.team.team.id)!.element));
      shownRows = order;
      if (animate) {
        rows.forEach((r, id) => {
          const dy = before.get(id)! - r.element.getBoundingClientRect().top;
          if (dy) r.element.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], 400);
        });
      }
    }

    drawTicker();
    drawPanel();
    drawRanking();
  }

  /** 総合順位と区間順位の切り替え。区間順位は表示中の区間の予想タイム順 */
  function drawRanking(): void {
    const by = position.bySection;
    list.hidden = by;
    sectionList.hidden = !by;
    modeButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === (by ? 1 : 0))));
    modeButtons[1]!.textContent = `${shownSection}区の順位`;
    if (!by || shownRanking === shownSection) return;
    shownRanking = shownSection;
    const ranked = race.sectionRanks[shownSection - 1]!;
    const best = ranked.find((r) => r.rank != null)!.value;
    sectionList.replaceChildren(
      ...ranked.map((r) => {
        const t = race.teams.find((u) => u.team.id === r.teamId)!;
        const gap = r.value - best;
        return h(
          "li",
          { color: t.team.color, ...tappable(r.teamId) },
          h("span", { class: "rank" }, rankText(r.rank)),
          h("span", { class: "who" }, h("b", {}, t.team.short), h("small", {}, t.runners[shownSection - 1]!)),
          h(
            "span",
            { class: "gaps" },
            h("span", { class: "gap" }, formatTime(r.value)),
            h("small", {}, r.rank === 1 ? "区間トップ" : gap < 0 ? `-${formatTime(-gap)}` : formatGap(gap)),
          ),
        );
      }),
    );
  }

  function drawTicker(): void {
    const { day, clock } = position;
    const past = events.filter((e) => e.day === day && e.time <= clock);
    const key = `${day}:${past.length}`;
    if (key === shownTicker) return;
    shownTicker = key;
    ticker.replaceChildren(...past.slice(-1).map(eventItem));
  }

  const eventItem = (e: RaceEvent): HTMLElement =>
    h("li", { class: e.kind }, h("time", {}, formatTime(e.time)), e.text);

  /** 直近に全大学がたすきをつないだ区間の成績。区切りでは往路・復路の結果も出す */
  function drawPanel(): void {
    const { day, clock } = position;
    const done = daySections(day).filter((s) => race.teams.every((t) => t.legs[s - 1]!.finish <= clock)).at(-1)
      ?? (day === 1 ? 5 : 0);
    const restart = day === 1 && clock < 700;
    const key = `${day}:${done}:${restart}`;
    if (key === shownPanel) return;
    shownPanel = key;
    if (!done) {
      panel.replaceChildren(h("p", { class: "muted" }, "区間の成績は、全大学が中継所に着くと表示されます。"));
      return;
    }
    const parts: HTMLElement[] = [];
    if (restart) parts.push(h("h3", {}, "復路のスタート"), startTable());
    if (day === 0 && done === 5) parts.push(h("h3", {}, "往路の結果"), timeTable(race, race.outward));
    if (day === 1 && done === 10) {
      parts.push(h("h3", {}, "総合順位"), timeTable(race, race.overall, true), h("h3", {}, "復路順位"), timeTable(race, race.inbound));
    }
    parts.push(h("h3", {}, `${done}区の成績`), sectionTable(data, race, done));
    panel.replaceChildren(...parts);
  }

  function startTable(): HTMLElement {
    const teams = [...race.teams].sort((a, b) => a.legs[5]!.start - b.legs[5]!.start || a.outward - b.outward);
    return table(
      ["大学", "出発", ""],
      teams.map((t) =>
        h(
          "tr",
          {},
          h("td", { class: "team", color: t.team.color }, t.team.short),
          h("td", {}, t.legs[5]!.start === 0 ? "8:00:00" : `+${formatTime(t.legs[5]!.start)}`),
          h("td", {}, t.legs[5]!.early ? "一斉" : "時差"),
        ),
      ),
    );
  }

  function setPlaying(value: boolean): void {
    playing = value;
    play.textContent = playing ? "一時停止" : "再生";
    cancelAnimationFrame(frame);
    if (!playing) return;
    if (position.day === 1 && position.clock >= race.dayEnd[1]) jump(0, 0);
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function tick(now: number): void {
    const passed = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    position.clock += passed * position.speed;
    if (position.clock >= race.dayEnd[position.day]) {
      if (position.day === 0) {
        position.clock = race.dayEnd[0];
        draw(true);
        // 往路の結果を見られるように、いったん止める
        setPlaying(false);
        play.textContent = "復路へ";
        play.onclick = () => {
          jump(1, 0);
          setPlaying(true);
        };
        return;
      }
      position.clock = race.dayEnd[1];
      draw(true);
      setPlaying(false);
      return;
    }
    draw(true);
    frame = requestAnimationFrame(tick);
  }

  /** 往路の終わりで「復路へ」に変えたボタンを戻す */
  function resetPlayButton(): void {
    play.textContent = playing ? "一時停止" : "再生";
    play.onclick = () => setPlaying(!playing);
  }

  function jump(day: Day, clock: number): void {
    position.day = day;
    position.clock = Math.min(clock, race.dayEnd[day]);
    previousRank.clear();
    changedUntil.clear();
    resetPlayButton();
    draw(false);
  }

  const jumps = h(
    "select",
    {
      "aria-label": "区間を選ぶ",
      onchange: () => {
        const section = Number(jumps.value);
        if (section > 10) jump(1, race.dayEnd[1]);
        else jump(dayOf(section), sectionStart(section));
      },
    },
    ...Array.from({ length: 10 }, (_, i) => h("option", { value: String(i + 1) }, `${i + 1}区`)),
    h("option", { value: "11" }, "最終"),
  );
  const speed = h("button", {
    class: "speed",
    "aria-label": "再生速度を変える",
    onclick: () => {
      position.speed = SPEEDS[(SPEEDS.indexOf(position.speed) + 1) % SPEEDS.length]!;
      speed.textContent = `×${position.speed}`;
    },
  }, `×${position.speed}`);

  root.replaceChildren(
    h("div", { class: "scoreboard" }, h("div", { class: "head" }, title, leadText, clockText), map.element),
    ticker,
    h("div", { class: "rank-bar" }, h("div", { class: "mode", role: "group", "aria-label": "順位の表示" }, ...modeButtons), edit),
    list,
    sectionList,
    panel,
    h("div", { class: "controls" }, h("div", { class: "control-row" }, play, speed, seek, jumps)),
  );
  resetPlayButton();
  draw(false);

  return () => setPlaying(false);
}
