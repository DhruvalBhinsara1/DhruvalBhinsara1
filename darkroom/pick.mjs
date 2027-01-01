// Decides which projects get circled. No network here, so it can be tested.

// Change these two lists to overrule the script.
export const ALWAYS = [];
export const NEVER = [
  "DhruvalBhinsara1", // this page
  "dhruval-portfolio", "thedhruvalgp", // linked at the top already
  "DhruvalBhinsara1.github.io", "walkping", "bandhuconnectplus-website", // privacy policies and landing pages
];

const DAY = 86400000;

// repo: { live, tests, commits, readme, ownFilm, pushed, described, stars }
export function score(repo, now = Date.now()) {
  const age = Math.max(0, now - new Date(repo.pushed)) / DAY;
  const points = {
    live: repo.live ? 25 : 0,
    work: Math.min(20, Math.round(4 * Math.log2(1 + repo.commits))),
    fresh: Math.round(20 * 0.5 ** (age / 120)),
    tests: repo.tests ? 10 : 0,
    readme: repo.readme > 1500 ? 10 : 0,
    film: repo.ownFilm ? 10 : 0,
    about: repo.described ? 5 : 0,
    stars: Math.min(10, repo.stars * 2),
  };
  return { points, total: Object.values(points).reduce((a, b) => a + b, 0) };
}

// Highest score first, but each pick makes the next one in the same language cost
// 6 points more, so seven websites can't push out all the machine learning.
export function pick(repos, count = 7) {
  const left = repos.filter((r) => !NEVER.includes(r.name));
  const picked = [];
  while (picked.length < count && left.length) {
    const worth = (r) =>
      (ALWAYS.includes(r.name) ? 1000 : 0) + r.total - 6 * picked.filter((p) => p.language === r.language).length;
    left.sort((a, b) => worth(b) - worth(a) || a.name.localeCompare(b.name));
    picked.push(left.shift());
  }
  return picked;
}

export function reasons(r) {
  const list = [
    r.live && "a live site",
    r.tests && "tests",
    `${r.commits} commit${r.commits === 1 ? "" : "s"}`,
    r.stars > 1 && `${r.stars} stars`,
  ].filter(Boolean);
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
}

// "CiteSlip — private document chat. More." -> "Private document chat"
export function oneLine(text, name, max = 150) {
  let s = (text || "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`<>|]/g, "").replace(/\s+/g, " ").trim();
  const dash = s.match(/^(.{1,40}?)\s+[—–-]\s+(.+)$/);
  if (dash && dash[1].toLowerCase().replace(/\W/g, "") === name.toLowerCase().replace(/\W/g, "")) s = dash[2];
  s = s.replace(/^[\w ]{2,40}? is an? (?=\w)/, "").replace(/\s+[—–]\s+/g, ", ").split(/:\s*(?:[-*]\s|$)/)[0];
  // Whole sentences for as long as they fit.
  const [first, ...more] = s.split(/(?<=[a-z0-9)])\.(?:\s+|$)/).filter(Boolean);
  s = first || "";
  for (const next of more) if (s.length + next.length + 2 <= max) s += `. ${next}`; else break;
  if (s.length > max) s = s.slice(0, max).replace(/[\s,(+]+\S*$/, "");
  if (s.split("(").length > s.split(")").length) s = s.slice(0, s.lastIndexOf("(")).trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
