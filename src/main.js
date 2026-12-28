import matchesFile from "../data/matches.json";
import imageMeta from "../data/image-meta.json";
import { equivalentImageIndex } from "./graphics.js";
import { arsenalView, compareMatches, formatPair, ratesOf, recordOf, resultWord } from "./score.js";
import { renderMarkdown } from "./markdown.js";
import "./style.css";

const reportFiles = import.meta.glob("../data/reports/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

const DEFAULT_SEASON = matchesFile.default_season || matchesFile.season || "2026-27";
const SEASON_ORDER = ["2026-27", "2025-26"];

const COMP_ORDER = [
  "Community Shield",
  "Premier League",
  "Champions League",
  "League Cup",
  "FA Cup",
];

const COMP_INITIALS = {
  "Premier League": "PL",
  "Champions League": "CL",
  "League Cup": "LC",
  "Carabao Cup": "LC",
  "Community Shield": "CS",
  "FA Cup": "FAC",
  "Europa League": "EL",
  "Europa Conference League": "ECL",
  "Conference League": "ECL",
};

function competitionInitials(name) {
  if (COMP_INITIALS[name]) return COMP_INITIALS[name];
  const words = String(name || "")
    .split(/[\s-]+/)
    .filter((word) => word && !["of", "the", "and", "a"].includes(word.toLowerCase()));
  const initials = words.map((word) => word[0]).join("").toUpperCase();
  return (initials || String(name || "").slice(0, 3).toUpperCase()).slice(0, 4);
}

function matchSeason(match) {
  return match.season || DEFAULT_SEASON;
}

function seasonLabel(season) {
  return String(season || "").replace("-", "–");
}

const matches = [...matchesFile.matches]
  .filter((match) => match.team === "Men")
  .sort(compareMatches);

const seasons = [...SEASON_ORDER];

const state = {
  view: "fixtures",
  season: DEFAULT_SEASON,
  competition: "All",
  matchDate: matches.find((match) => matchSeason(match) === DEFAULT_SEASON)?.date ?? matches[0]?.date ?? null,
  lightbox: null,
  report: null,
};

const app = document.querySelector("#app");

function seasonMatches() {
  return matches.filter((match) => matchSeason(match) === state.season);
}

function competitions() {
  const present = new Set(seasonMatches().map((match) => match.competition));
  const ordered = COMP_ORDER.filter((name) => present.has(name));
  for (const name of present) {
    if (!ordered.includes(name)) ordered.push(name);
  }
  return ordered;
}

function visibleMatches() {
  const list = seasonMatches();
  if (state.competition === "All") return list;
  return list.filter((match) => match.competition === state.competition);
}

function venueTitle(venue) {
  if (venue === "H") return "Home";
  if (venue === "A") return "Away";
  if (venue === "N") return "Neutral";
  return venue;
}

function flatImages(match) {
  const images = [];
  match.posts.forEach((post, postIndex) => {
    post.images.forEach((image, imageIndex) => {
      images.push({
        ...image,
        post,
        postIndex,
        imageIndex,
        globalIndex: images.length,
      });
    });
  });
  return images;
}

function formatDate(iso) {
  const date = new Date(`${iso}T12:00:00Z`);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatStamp(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hourCycle: "h23",
  }) + " UTC";
}

function asset(path) {
  const base = import.meta.env.BASE_URL || "/";
  const prefix = base.endsWith("/") ? base : `${base}/`;
  return `${prefix}${String(path).replace(/^\/+/, "")}`;
}

function thumbSrc(file) {
  return asset(`thumbs/${file.replace(/\.[^.]+$/, "")}.webp`);
}

function fullSrc(file) {
  return asset(`images/${file}`);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === "ariaPressed") node.setAttribute("aria-pressed", String(value));
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child) node.append(child);
  }
  return node;
}

function thumbButton(image, match) {
  const meta = imageMeta[image.file] || {};
  const height = meta.w ? Math.round(400 * (meta.h / meta.w)) : 300;
  const img = el("img", {
    src: thumbSrc(image.file),
    alt: image.post.title || `${match.opponent} graphic`,
    width: "400",
    height: String(height),
    decoding: "async",
    // Eager on purpose. Native lazy-loading does not reliably fetch images
    // inside a horizontal overflow strip, so those frames stay blank until
    // the lightbox opens the JPEG. Thumbs are small enough to load up front.
    loading: "eager",
  });
  img.addEventListener("error", () => {
    const fallback = fullSrc(image.file);
    if (img.dataset.fallback === "1" || img.src.endsWith(fallback)) return;
    img.dataset.fallback = "1";
    img.src = fallback;
  });
  return el(
    "button",
    {
      type: "button",
      class: "thumb",
      "aria-label": `${image.post.title || "Graphic"}, image ${image.imageIndex + 1}. Open full size.`,
      onClick: () => openLightbox(match, image.globalIndex),
    },
    [img],
  );
}

function renderRecord(list) {
  const record = recordOf(list);
  const box = el("div", { class: "record", "aria-label": "Record in this filter" });
  for (const key of ["P", "W", "D", "L"]) {
    const cell = el("div", { class: key.toLowerCase() }, [
      el("b", { text: String(record[key]) }),
      el("span", { text: key === "P" ? "Pld" : key }),
    ]);
    box.append(cell);
  }
  return box;
}

function renderRates(list) {
  const rates = ratesOf(list);
  const box = el("div", { class: "record rates", "aria-label": "Rates in this filter" });
  for (const [key, label] of [
    ["ppg", "PPG"],
    ["gfg", "GF/G"],
    ["gag", "GA/G"],
  ]) {
    box.append(el("div", { class: key }, [
      el("b", { text: rates[key] }),
      el("span", { text: label }),
    ]));
  }
  return box;
}

function renderHeader(list) {
  const header = el("header", { class: "topbar wrap" }, [
    el("div", { class: "brand" }, [
      el("div", { class: "mark", "aria-hidden": "true", text: "A" }),
      el("div", {}, [
        el("h1", { text: "ARSENAL" }),
        el("p", {}, [
          document.createTextNode(`Men's ${seasonLabel(state.season)} · graphics by `),
          el("a", {
            href: "https://x.com/scottjwillis",
            target: "_blank",
            rel: "noreferrer",
            text: "@scottjwillis",
          }),
        ]),
      ]),
    ]),
    el("div", { class: "summary" }, [renderRecord(list), renderRates(list)]),
  ]);
  return header;
}

function renderToolbar() {
  const views = el("div", { class: "views", role: "group", "aria-label": "View" });
  for (const [id, label] of [
    ["fixtures", "Fixtures"],
    ["gallery", "Match gallery"],
  ]) {
    views.append(
      el("button", {
        type: "button",
        ariaPressed: state.view === id,
        text: label,
        onClick: () => {
          state.view = id;
          syncHash();
          render();
        },
      }),
    );
  }
  const seasonPicker = el("div", { class: "seasons", role: "group", "aria-label": "Season" });
  for (const season of seasons) {
    seasonPicker.append(
      el("button", {
        type: "button",
        ariaPressed: state.season === season,
        text: seasonLabel(season),
        onClick: () => {
          state.season = season;
          state.competition = "All";
          state.matchDate = visibleMatches()[0]?.date ?? null;
          document.title = `Arsenal ${seasonLabel(state.season)} · Cannon Stats`;
          syncHash();
          render();
        },
      }),
    );
  }
  const filters = el("div", { class: "filters", role: "group", "aria-label": "Competition" });
  for (const name of ["All", ...competitions()]) {
    filters.append(
      el("button", {
        type: "button",
        ariaPressed: state.competition === name,
        text: name,
        onClick: () => {
          state.competition = name;
          const stillVisible = visibleMatches().some((match) => match.date === state.matchDate);
          if (!stillVisible) state.matchDate = visibleMatches()[0]?.date ?? null;
          syncHash();
          render();
        },
      }),
    );
  }
  return el("div", { class: "toolbar wrap" }, [views, seasonPicker, filters]);
}

function reportSource(match) {
  const name = match.report;
  if (!name || typeof name !== "string" || name.includes("/") || name.includes("\\") || name.includes("..")) {
    return null;
  }
  const entry = Object.entries(reportFiles).find(([path]) => path.endsWith(`/${name}`));
  return entry ? entry[1] : null;
}

function highlightsUrl(match) {
  const url = match.highlights;
  if (typeof url !== "string" || !url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const allowed = host === "www.youtube.com" || host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be";
    if (parsed.protocol !== "https:" || !allowed) return null;
    return url;
  } catch {
    return null;
  }
}

function highlightsButton(match) {
  const url = highlightsUrl(match);
  if (!url) return null;
  const link = el("a", {
    class: "report-btn highlights-btn",
    href: url,
    target: "_blank",
    rel: "noopener noreferrer",
    text: "Y",
    title: "Highlights",
    "aria-label": "Highlights",
  });
  link.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
  });
  link.addEventListener("click", (event) => {
    event.stopPropagation();
  });
  return link;
}

function reportButton(match) {
  const markdown = reportSource(match);
  if (!markdown) return null;
  const button = el("button", {
    type: "button",
    class: "report-btn",
    text: "R",
    title: "Match report",
    "aria-label": "Match report",
  });
  button.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openReport(match, markdown);
  });
  return button;
}

function renderFixture(match) {
  const view = arsenalView(match);
  const score = formatPair(view.goalsFor, view.goalsAgainst);
  const xg = formatPair(view.xgFor, view.xgAgainst);
  const images = flatImages(match);
  const meta = el("div", { class: "fixture-meta" }, [
    el("div", { class: "when-row" }, [
      el("div", { class: "when", text: formatDate(match.date) }),
      el("div", {
        class: "comp",
        "data-comp": match.competition,
        title: match.competition,
        "aria-label": match.competition,
        text: competitionInitials(match.competition),
      }),
    ]),
    el("h2", { class: "opponent" }, [
      document.createTextNode(match.opponent),
      el("span", { class: "venue", title: venueTitle(match.venue), text: match.venue }),
    ]),
    el("div", { class: "scoreline" }, [
      el("div", { class: "score", text: score }),
      el("div", {
        class: `result result-${view.result}`,
        title: resultWord(view.result),
        text: view.result,
      }),
    ]),
    el("div", { class: "xg" }, [
      document.createTextNode("xG "),
      el("b", { text: xg || "—" }),
    ]),
    el("div", { class: "count-row" }, [
      el("div", { class: "count", text: `${images.length} graphics` }),
      el("div", { class: "card-actions" }, [highlightsButton(match), reportButton(match)]),
    ]),
  ]);

  const strip = el("div", { class: "strip", tabindex: "0", "aria-label": `${match.opponent} graphics` });
  for (const post of match.posts) {
    const group = el("div", { class: "post-group" });
    for (const image of post.images) {
      const flat = images.find((item) => item.file === image.file);
      group.append(thumbButton(flat, match));
    }
    strip.append(group);
  }
  const nudge = el("button", {
    type: "button",
    class: "nudge",
    "aria-label": `Scroll ${match.opponent} graphics`,
    text: "›",
    onClick: () => {
      strip.scrollBy({ left: Math.max(240, strip.clientWidth * 0.8), behavior: "smooth" });
    },
  });
  return el("article", { class: "fixture" }, [
    meta,
    el("div", { class: "strip-wrap" }, [strip, nudge]),
  ]);
}

function renderFixtures(list) {
  const root = el("section", { class: "fixtures wrap", "aria-label": "Fixtures" });
  if (!list.length) {
    root.append(el("p", { class: "empty", text: "No matches in this competition yet." }));
    return root;
  }
  for (const match of list) root.append(renderFixture(match));
  return root;
}

function renderGallery(list) {
  const root = el("section", { class: "gallery wrap", "aria-label": "Match gallery" });
  if (!list.length) {
    root.append(el("p", { class: "empty", text: "No matches in this competition yet." }));
    return root;
  }
  const picker = el("div", { class: "picker", role: "listbox", "aria-label": "Choose a match" });
  for (const match of list) {
    const view = arsenalView(match);
    picker.append(
      el("button", {
        type: "button",
        class: "match-chip",
        role: "option",
        ariaPressed: match.date === state.matchDate,
        onClick: () => {
          state.matchDate = match.date;
          syncHash();
          render();
        },
      }, [
        el("strong", { text: match.opponent }),
        el("small", {
          text: `${formatDate(match.date)} · ${match.venue} · ${formatPair(view.goalsFor, view.goalsAgainst)} ${view.result}`,
        }),
      ]),
    );
  }
  root.append(picker);
  const match = list.find((item) => item.date === state.matchDate) || list[0];
  state.matchDate = match.date;
  const images = flatImages(match);
  for (const post of match.posts) {
    const grid = el("div", { class: "grid" });
    for (const image of post.images) {
      const flat = images.find((item) => item.file === image.file);
      grid.append(thumbButton(flat, match));
    }
    const header = el("header", {}, [
      el("div", {}, [
        el("h3", { text: post.title || "Post" }),
        post.posted_utc ? el("time", { datetime: post.posted_utc, text: formatStamp(post.posted_utc) }) : null,
      ]),
      el("a", {
        href: post.url,
        target: "_blank",
        rel: "noreferrer",
        text: "Source post",
      }),
    ]);
    root.append(el("article", { class: "post" }, [header, grid]));
  }
  return root;
}

function ensureLightbox() {
  let dialog = document.querySelector("dialog.lb");
  if (dialog) return dialog;
  dialog = el("dialog", { class: "lb", "aria-label": "Graphic" });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeLightbox();
  });
  dialog.addEventListener("close", () => {
    state.lightbox = null;
  });
  document.body.append(dialog);
  return dialog;
}

function openLightbox(match, index) {
  const images = flatImages(match);
  state.lightbox = { match, images, index };
  const dialog = ensureLightbox();
  paintLightbox();
  if (!dialog.open) dialog.showModal();
}

function closeLightbox() {
  const dialog = document.querySelector("dialog.lb");
  state.lightbox = null;
  if (dialog?.open) dialog.close();
}

function stepLightbox(delta) {
  if (!state.lightbox) return;
  const next = state.lightbox.index + delta;
  if (next < 0 || next >= state.lightbox.images.length) return;
  state.lightbox.index = next;
  paintLightbox();
}

function graphicMatches() {
  return visibleMatches().filter((match) => flatImages(match).length > 0);
}

function stepMatch(direction) {
  if (!state.lightbox) return;
  const list = graphicMatches();
  const at = list.findIndex((match) => match.date === state.lightbox.match.date);
  const target = at < 0 ? null : list[at + direction];
  if (!target) return;
  const images = flatImages(target);
  const index = equivalentImageIndex(state.lightbox.images, state.lightbox.index, images);
  state.lightbox = { match: target, images, index: Math.max(0, index) };
  paintLightbox();
}

function paintLightbox() {
  const dialog = ensureLightbox();
  const { match, images, index } = state.lightbox;
  const image = images[index];
  const list = graphicMatches();
  const at = list.findIndex((item) => item.date === match.date);
  dialog.replaceChildren(
    el("div", { class: "lb-frame" }, [
      el("div", { class: "lb-top" }, [
        el("div", { class: "lb-count", text: `${index + 1} / ${images.length}` }),
        el("button", {
          type: "button",
          class: "lb-close",
          text: "Close",
          onClick: closeLightbox,
        }),
      ]),
      el("div", { class: "lb-stage" }, [
        el("button", {
          type: "button",
          class: "lb-nav up",
          "aria-label": "Newer match",
          text: "↑",
          hidden: at <= 0 ? "" : null,
          onClick: () => stepMatch(-1),
        }),
        el("button", {
          type: "button",
          class: "lb-nav prev",
          "aria-label": "Previous graphic",
          text: "‹",
          disabled: index === 0 ? "" : null,
          onClick: () => stepLightbox(-1),
        }),
        el("img", {
          src: fullSrc(image.file),
          alt: image.post.title || "Match graphic",
        }),
        el("button", {
          type: "button",
          class: "lb-nav next",
          "aria-label": "Next graphic",
          text: "›",
          disabled: index === images.length - 1 ? "" : null,
          onClick: () => stepLightbox(1),
        }),
        el("button", {
          type: "button",
          class: "lb-nav down",
          "aria-label": "Older match",
          text: "↓",
          hidden: at < 0 || at >= list.length - 1 ? "" : null,
          onClick: () => stepMatch(1),
        }),
      ]),
      el("div", { class: "lb-bottom" }, [
        el("div", { class: "lb-links" }, [
          el("a", {
            href: image.url,
            target: "_blank",
            rel: "noreferrer",
            text: "Original image",
          }),
          el("a", {
            href: image.post.url,
            target: "_blank",
            rel: "noreferrer",
            text: "Source post",
          }),
        ]),
        el("div", { class: "lb-caption" }, [
          el("p", { class: "lb-match", text: `${match.opponent} · ${formatDate(match.date)}` }),
          el("p", { class: "lb-title", text: image.post.title || "" }),
        ]),
      ]),
    ]),
  );
  const next = images[index + 1];
  if (next) {
    const preload = new Image();
    preload.src = fullSrc(next.file);
  }
}

function ensureReportDialog() {
  let dialog = document.querySelector("dialog.report");
  if (dialog) return dialog;
  dialog = el("dialog", { class: "report", "aria-label": "Match report" });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeReport();
  });
  dialog.addEventListener("close", () => {
    state.report = null;
  });
  document.body.append(dialog);
  return dialog;
}

function openReport(match, markdown) {
  state.report = match;
  const dialog = ensureReportDialog();
  const body = el("div", { class: "report-body" });
  body.append(renderMarkdown(markdown));
  dialog.replaceChildren(
    el("div", { class: "report-frame" }, [
      el("div", { class: "report-top" }, [
        el("h2", { class: "report-heading", text: `${match.opponent} report` }),
        el("button", {
          type: "button",
          class: "report-close",
          text: "Close",
          "aria-label": "Close report",
          onClick: (event) => {
            event.stopPropagation();
            closeReport();
          },
        }),
      ]),
      body,
    ]),
  );
  if (!dialog.open) dialog.showModal();
  dialog.querySelector(".report-close")?.focus();
}

function closeReport() {
  const dialog = document.querySelector("dialog.report");
  state.report = null;
  if (dialog?.open) dialog.close();
}

function render() {
  const list = visibleMatches();
  app.replaceChildren(
    renderHeader(list),
    renderToolbar(),
    state.view === "gallery" ? renderGallery(list) : renderFixtures(list),
    el("footer", { class: "site-footer wrap" }, [
      document.createTextNode("Images are served from this site. Source posts stay on X. "),
      document.createTextNode("Women's matches are not included."),
    ]),
  );
  requestAnimationFrame(() => {
    for (const wrap of document.querySelectorAll(".strip-wrap")) {
      const strip = wrap.querySelector(".strip");
      const nudge = wrap.querySelector(".nudge");
      if (strip && nudge && strip.scrollWidth <= strip.clientWidth + 8) nudge.hidden = true;
    }
  });
  bindStripSync();
}

function bindStripSync() {
  const strips = [...document.querySelectorAll(".fixtures .strip")];
  if (!strips.length) return;
  let frame = 0;

  const follow = (source) => {
    const left = source.scrollLeft;
    for (const strip of strips) {
      if (strip === source) continue;
      const before = strip.scrollLeft;
      if (Math.abs(before - left) < 0.5) continue;
      strip.dataset.sync = "1";
      strip.scrollLeft = left;
      if (strip.scrollLeft === before) delete strip.dataset.sync;
    }
  };

  for (const strip of strips) {
    strip.addEventListener("scroll", () => {
      if (strip.dataset.sync === "1") {
        delete strip.dataset.sync;
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => follow(strip));
    }, { passive: true });

    strip.addEventListener("wheel", (event) => {
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      const max = strip.scrollWidth - strip.clientWidth;
      if (max <= 0) return;
      const next = Math.max(0, Math.min(max, strip.scrollLeft + delta));
      if (next === strip.scrollLeft) return;
      event.preventDefault();
      strip.scrollLeft = next;
    }, { passive: false });

    bindStripDrag(strip);
  }
}

function bindStripDrag(strip) {
  let pointerId = null;
  let startX = 0;
  let startLeft = 0;
  let dragged = false;

  strip.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    pointerId = event.pointerId;
    startX = event.clientX;
    startLeft = strip.scrollLeft;
    dragged = false;
  });

  strip.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointerId) return;
    const dx = event.clientX - startX;
    if (!dragged && Math.abs(dx) < 5) return;
    if (!dragged) {
      dragged = true;
      strip.classList.add("is-dragging");
      strip.setPointerCapture(event.pointerId);
    }
    strip.scrollLeft = startLeft - dx;
  });

  const finish = (event) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    strip.classList.remove("is-dragging");
    if (!dragged) return;
    const blockClick = (clickEvent) => {
      clickEvent.preventDefault();
      clickEvent.stopPropagation();
    };
    strip.addEventListener("click", blockClick, true);
    setTimeout(() => strip.removeEventListener("click", blockClick, true), 0);
  };
  strip.addEventListener("pointerup", finish);
  strip.addEventListener("pointercancel", finish);
}

function syncHash() {
  const params = new URLSearchParams();
  params.set("view", state.view);
  if (state.season !== DEFAULT_SEASON) params.set("season", state.season);
  if (state.competition !== "All") params.set("comp", state.competition);
  if (state.view === "gallery" && state.matchDate) params.set("match", state.matchDate);
  const next = `#${params.toString()}`;
  if (location.hash !== next) history.replaceState(null, "", next);
}

function readHash() {
  const params = new URLSearchParams(location.hash.replace(/^#/, ""));
  const view = params.get("view");
  if (view === "gallery" || view === "fixtures") state.view = view;
  const season = params.get("season");
  if (season && seasons.includes(season)) state.season = season;
  else state.season = DEFAULT_SEASON;
  const comp = params.get("comp");
  if (comp && (comp === "All" || competitions().includes(comp))) state.competition = comp;
  else state.competition = "All";
  const match = params.get("match");
  if (match && seasonMatches().some((item) => item.date === match)) state.matchDate = match;
  else if (!seasonMatches().some((item) => item.date === state.matchDate)) {
    state.matchDate = visibleMatches()[0]?.date ?? null;
  }
}

document.addEventListener("keydown", (event) => {
  if (state.report) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeReport();
    }
    return;
  }
  if (!state.lightbox) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeLightbox();
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    stepLightbox(1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    stepLightbox(-1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    stepMatch(-1);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    stepMatch(1);
  }
});

let touchStart = null;
document.addEventListener("touchstart", (event) => {
  if (!state.lightbox || state.report) return;
  const touch = event.changedTouches[0];
  touchStart = { x: touch.clientX, y: touch.clientY };
}, { passive: true });
document.addEventListener("touchend", (event) => {
  if (!state.lightbox || state.report || !touchStart) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStart.x;
  const dy = touch.clientY - touchStart.y;
  touchStart = null;
  if (Math.abs(dy) >= 40 && Math.abs(dy) > Math.abs(dx)) {
    stepMatch(dy < 0 ? -1 : 1);
    return;
  }
  if (Math.abs(dx) < 40) return;
  stepLightbox(dx < 0 ? 1 : -1);
}, { passive: true });

readHash();
document.title = `Arsenal ${seasonLabel(state.season)} · Cannon Stats`;
render();
window.addEventListener("hashchange", () => {
  readHash();
  render();
});
