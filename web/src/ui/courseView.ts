/** コースの高低差の図。上段はその日の全体、下段はいまの区間と全大学の位置 */
import { h } from "../dom";
import { elevationAt, nextMark, stackLevels } from "../elevation";
import { cumulativeKm, daySections, type Day, type Standing } from "../race";
import type { Course, Section } from "../types";

const SVG = "http://www.w3.org/2000/svg";
/** 下段の図の高さ（px）と、点を積むための上の余白 */
const ZOOM_H = 56;
const ZOOM_TOP = 34;

function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** 区間の輪郭を x0〜x1（全体1000）に描く点列。縦は0〜100 */
function outline(section: Section, x0: number, x1: number, top: number): string {
  const p = section.profile ?? [0, 0];
  return p
    .map((m, i) => `L${(x0 + ((x1 - x0) * i) / (p.length - 1)).toFixed(1)} ${(100 - (m / top) * 100).toFixed(1)}`)
    .join("");
}

const area = (line: string, x0: number, x1: number): string => `M${x0} 100${line}L${x1} 100Z`;

export function courseView(course: Course): { element: HTMLElement; update: (day: Day, list: Standing[], lead: Standing) => void } {
  const km = cumulativeKm(course);

  const dayMap = svg("svg", { viewBox: "0 0 1000 100", preserveAspectRatio: "none", class: "profile" });
  const dayLabels = h("div", { class: "day-labels" });
  const marker = h("span", { class: "marker" });
  const overview = h("div", { class: "overview" });
  overview.append(dayMap, marker);

  const zoomMap = svg("svg", { viewBox: "0 0 1000 100", preserveAspectRatio: "none", class: "profile" });
  const marks = h("div", { class: "marks" });
  const scale = h("span", { class: "scale" });
  const dots = new Map<string, HTMLElement>();
  const zoom = h("div", { class: "zoom" });
  zoom.append(zoomMap, scale);
  const where = h("div", { class: "where" });

  let shownDay: Day | null = null;
  let shownSection = 0;

  function drawDay(day: Day): void {
    const sections = daySections(day).map((s) => course.sections[s - 1]!);
    const from = km[day * 5]!;
    const length = km[day * 5 + 5]! - from;
    const top = 1000;
    dayMap.replaceChildren();
    dayLabels.replaceChildren();
    for (const s of sections) {
      const x0 = ((km[s.section - 1]! - from) / length) * 1000;
      const x1 = ((km[s.section]! - from) / length) * 1000;
      dayMap.append(svg("path", { d: area(outline(s, x0, x1, top), x0, x1), class: "land", "data-section": s.section }));
      dayLabels.append(h("span", { style: `left:${x0 / 10}%;width:${(x1 - x0) / 10}%` }, `${s.section}区`));
    }
  }

  function drawSection(section: Section): number {
    const top = Math.max(...(section.profile ?? [0])) > 100 ? 1000 : 80;
    const line = outline(section, 0, 1000, top);
    zoomMap.replaceChildren(
      svg("path", { d: area(line, 0, 1000), class: "land" }),
      svg("path", { d: `M${line.slice(1)}`, class: "ridge" }),
    );
    scale.textContent = `${section.km}km・図の高さ ${top}m`;
    marks.replaceChildren(
      ...(section.marks ?? []).map(([name, at], i) => {
        const ratio = at / section.km;
        return h("span", {
          class: `${i % 2 ? "low" : ""}${ratio > 0.8 ? " right" : ratio < 0.12 ? " left" : ""}`,
          style: `left:${ratio * 100}%`,
        }, name);
      }),
    );
    return top;
  }

  let top = 80;

  return {
    element: h("div", { class: "course" }, overview, dayLabels, where, zoom, marks),
    update(day, list, lead) {
      const section = course.sections[lead.road.section - 1]!;
      if (day !== shownDay) {
        shownDay = day;
        drawDay(day);
      }
      if (section.section !== shownSection) {
        shownSection = section.section;
        top = drawSection(section);
        dayMap.querySelectorAll("path").forEach((p) => p.classList.toggle("now", p.getAttribute("data-section") === String(shownSection)));
      }

      const from = km[day * 5]!;
      const inSection = Math.min(section.km, Math.max(0, lead.road.km - km[section.section - 1]!));
      marker.style.left = `${((lead.road.km - from) / (km[day * 5 + 5]! - from)) * 100}%`;
      marker.style.bottom = `${(elevationAt(section, inSection) / 1000) * 100}%`;
      const next = nextMark(section, inSection);
      where.textContent = `先頭は標高 ${Math.round(elevationAt(section, inSection))}m・${next.name}まであと ${next.left.toFixed(1)}km`;

      // 前後の区間にいる大学は両端に置く
      const ratios = list.map((s) => Math.min(1, Math.max(0, (s.road.km - km[section.section - 1]!) / section.km)));
      const width = zoom.clientWidth || 340;
      const levels = stackLevels(ratios.map((r) => r * width), 14, 5);
      list.forEach((s, i) => {
        const id = s.team.team.id;
        let dot = dots.get(id);
        if (!dot) {
          dot = h("span", { class: "dot", color: s.team.team.color }, s.team.team.short.slice(0, 1));
          dots.set(id, dot);
          zoom.append(dot);
        }
        const height = (elevationAt(section, ratios[i]! * section.km) / top) * ZOOM_H;
        dot.style.left = `${ratios[i]! * 100}%`;
        dot.style.bottom = `${height + levels[i]! * 9}px`;
        dot.style.zIndex = String(list.length - i);
      });
      zoom.style.height = `${ZOOM_H + ZOOM_TOP}px`;
      zoomMap.style.height = `${ZOOM_H}px`;
    },
  };
}
