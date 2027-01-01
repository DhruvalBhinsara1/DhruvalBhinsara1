// Looks at every public repo, films the ones worth showing, and rewrites the README.
// Run: npm run darkroom   (needs Chrome and ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { NEVER, oneLine, pick, reasons, score } from "./pick.mjs";
import { sheet } from "./sheet.mjs";

const USER = "DhruvalBhinsara1";
const OUT = "prints";
const PRINTS = `https://raw.githubusercontent.com/${USER}/${USER}/prints`;
const SIZE = { width: 1280, height: 800 };
const FPS = 10;

// What to click while filming a live site. A site that isn't listed gets a slow scroll.
const SCENES = {
  vuelta: ["#showExample"],
  barrio: ["text=Someone broke into my account"],
  ML_Project: [".beds label:last-child", "#size", "#age"], // more rooms, bigger, older
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);

async function gh(path, type = "application/vnd.github+json") {
  const token = process.env.GITHUB_TOKEN;
  const r = await fetch(`https://api.github.com/${path}`, {
    headers: { accept: type, "user-agent": "contact-sheet", ...(token && { authorization: `Bearer ${token}` }) },
  });
  if (r.status === 404 || r.status === 409) return null; // no README, or an empty repo
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${path}`);
  return r;
}
const file = async (repo, path) =>
  Buffer.from(await (await gh(`repos/${USER}/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, "application/vnd.github.raw")).arrayBuffer());

async function opens(url) {
  if (!/^https?:/.test(url || "") || /\/\/github\.com/.test(url)) return false;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    return r.ok && /text\/html/.test(r.headers.get("content-type") || "");
  } catch {
    return false;
  }
}

async function inspect(r) {
  const [treeRes, readmeRes, commitRes, live] = await Promise.all([
    gh(`repos/${USER}/${r.name}/git/trees/${r.default_branch}?recursive=1`),
    gh(`repos/${USER}/${r.name}/readme`, "application/vnd.github.raw"),
    gh(`repos/${USER}/${r.name}/commits?per_page=1`),
    opens(r.homepage),
  ]);
  const files = treeRes ? (await treeRes.json()).tree.filter((f) => f.type === "blob" && !/node_modules|\.venv/.test(f.path)) : [];
  const readme = readmeRes ? await readmeRes.text() : "";
  const commits = +(commitRes?.headers.get("link")?.match(/[?&]page=(\d+)>; rel="last"/)?.[1] || (commitRes ? 1 : 0));
  const shown = [...readme.matchAll(/!\[[^\]]*\]\(([^)\s]+)|<img[^>]*src="([^"]+)"/g)].map((m) => (m[1] || m[2]).replace(/^\.?\//, ""));
  const real = (p) => files.find((f) => f.path === decodeURIComponent(p));
  const pictures = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.path) && f.size > 15000 && f.size < 4e6);
  const inReadme = shown.map(real).filter((f) => pictures.includes(f));
  const inFolders = pictures.filter((f) => /(^|\/)(docs?|outputs?|plots|reports?|images|results|screenshots?|eda|assets|.*mockups?)\b[^/]*\//i.test(f.path) && !/icon|logo|mipmap|wave/i.test(f.path));
  const title = readme.match(/^#\s+(.+)$/m)?.[1].replace(/_/g, " ").replace(/[^\p{L}\p{N}\s.,'&+:—–|-]/gu, "").split(/\s[—–|-]\s|:\s/)[0].trim();
  const firstLine = readme.split(/\n\s*\n/).map((p) => p.trim()).find((p) => /^[A-Z][^#|<>]{50,}/.test(p) && !/https?:/.test(p));
  const repo = {
    name: r.name,
    title: title && title.length < 48 ? title : r.name.replace(/[-_]/g, " "),
    url: r.html_url,
    home: live ? r.homepage : null,
    about: oneLine(r.description || firstLine, r.name),
    language: r.language,
    pushed: r.pushed_at,
    stars: r.stargazers_count,
    described: !!r.description,
    readme: readme.length,
    tests: files.some((f) => /(^|\/)(tests?|__tests__)\/.*\.(m?[jt]sx?|py|kt|swift)$|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$/.test(f.path) && !/ExampleUnitTest|\/screens\//.test(f.path)),
    commits,
    live,
    gif: shown.map(real).find((f) => f && /\.gif$/i.test(f.path))?.path,
    pictures: (inReadme.length > 1 ? inReadme : inFolders.sort((a, b) => b.size - a.size)).slice(0, 5).map((f) => f.path),
    notebooks: files.filter((f) => f.path.endsWith(".ipynb") && f.size > 30000 && f.size < 2e6).sort((a, b) => b.size - a.size).slice(0, 2).map((f) => f.path),
  };
  repo.ownFilm = !!repo.gif;
  return { ...repo, ...score(repo) };
}

// Charts saved inside a notebook's results.
async function charts(r) {
  const found = [];
  for (const path of r.notebooks) {
    const nb = JSON.parse(await file(r.name, path));
    for (const cell of nb.cells || [])
      for (const out of cell.outputs || []) {
        const png = out.data?.["image/png"];
        if (png) found.push(Buffer.from([].concat(png).join(""), "base64"));
      }
  }
  return found.sort((a, b) => b.length - a.length).slice(0, 5);
}

// Records what Chrome draws while `act` runs, and saves it as a video.
async function film(browser, dir, act) {
  const page = await browser.newPage({ viewport: SIZE, reducedMotion: "no-preference" });
  try {
    const shots = [], cdp = await page.context().newCDPSession(page);
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      shots.push({ data, at: metadata.timestamp });
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    await act(page, () => cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: SIZE.width, maxHeight: SIZE.height }));
    await cdp.send("Page.stopScreencast");
    const end = Date.now() / 1000;
    if (!shots.length) throw new Error("nothing was filmed");
    shots.forEach((s, i) => writeFileSync(join(dir, `${i}.jpg`), Buffer.from(s.data, "base64")));
    const last = shots.length - 1;
    const list = shots.map((s, i) => `file '${i}.jpg'\nduration ${Math.max(0.01, (shots[i + 1]?.at ?? Math.max(end, s.at + 0.5)) - s.at).toFixed(3)}`);
    writeFileSync(join(dir, "list.txt"), `${list.join("\n")}\nfile '${last}.jpg'\n`);
    ffmpeg("-f", "concat", "-i", join(dir, "list.txt"), "-vf", `fps=${FPS * 2},scale=1280:800`, "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", join(dir, "film.mp4"));
    return join(dir, "film.mp4");
  } finally {
    await page.close();
  }
}

// Headless Chrome has no pointer, so draw one and glide it to what gets clicked.
async function point(page, el) {
  const box = await el.boundingBox({ timeout: 5000 });
  if (!box) throw new Error("not on screen");
  await page.evaluate(({ x, y }) => {
    let c = document.querySelector("#pointer");
    if (!c) {
      c = document.body.appendChild(document.createElement("div"));
      c.id = "pointer";
      c.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M5 2l14 11-6.5.9L9 20z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      Object.assign(c.style, { position: "fixed", left: 0, top: 0, zIndex: 2147483647, pointerEvents: "none", transform: "translate(760px,640px)", transition: "transform .7s cubic-bezier(.5,0,.2,1)" });
      c.getBoundingClientRect();
    }
    c.style.transform = `translate(${x}px,${y}px)`;
  }, { x: box.x + box.width / 2 - 6, y: box.y + box.height / 2 - 3 });
  await sleep(850);
}

const filmSite = (browser, dir, r) =>
  film(browser, dir, async (page, roll) => {
    await page.goto(r.home, { waitUntil: "load", timeout: 40000 });
    await sleep(2500);
    await roll();
    await sleep(1300);
    for (const target of SCENES[r.name] || []) {
      const el = page.locator(target).first();
      try {
        await el.scrollIntoViewIfNeeded({ timeout: 5000 });
        await point(page, el);
        await el.click({ timeout: 5000 });
      } catch {
        console.log(`  ${r.name}: could not click ${target}`);
      }
      await sleep(2400);
    }
    const far = SCENES[r.name] ? 620 : 1500;
    await page.evaluate(async ([far]) => {
      document.documentElement.style.scrollBehavior = "auto";
      const from = scrollY, to = Math.min(from + far, document.documentElement.scrollHeight - innerHeight), t0 = performance.now(), ms = 1400 + (to - from) * 1.6;
      await new Promise((done) => requestAnimationFrame(function go(t) {
        const k = Math.min(1, Math.max(0, (t - t0) / ms));
        scrollTo(0, from + (to - from) * (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2));
        k < 1 ? requestAnimationFrame(go) : done();
      }));
    }, [far]);
    await sleep(1500);
  });

// No site: the project's own pictures go past the window, one pull of the film at a time.
const filmPictures = (browser, dir, images) =>
  film(browser, dir, async (page, roll) => {
    const src = images.map((b) => `data:image/${b[0] === 0xff ? "jpeg" : b[0] === 0x52 ? "webp" : "png"};base64,${b.toString("base64")}`);
    await page.setContent(`<style>body{margin:0;background:#1b1916;overflow:hidden}#s{display:flex;gap:36px;align-items:center;height:800px;padding:0 60px;width:max-content;transition:transform .62s cubic-bezier(.77,0,.18,1)}img{height:690px;max-width:1160px;object-fit:contain;background:#fff;border-radius:6px}</style><div id="s">${src.map((s) => `<img src="${s}">`).join("")}</div>`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await roll();
    await sleep(1200);
    for (let i = 1; i < src.length; i++) {
      const more = await page.evaluate((i) => {
        const s = document.querySelector("#s"), max = s.scrollWidth - innerWidth, to = Math.min(max, document.images[i].offsetLeft - 60);
        const before = s.style.transform;
        s.style.transform = `translateX(${-Math.max(0, to)}px)`;
        return s.style.transform !== before;
      }, i);
      if (!more) break;
      await sleep(1750);
    }
    await sleep(500);
  });

async function shoot(browser, r) {
  const ways = [
    r.gif && (async (dir) => {
      writeFileSync(join(dir, "own.gif"), await file(r.name, r.gif));
      return join(dir, "own.gif");
    }),
    r.home && ((dir) => filmSite(browser, dir, r)),
    r.pictures.length > 1 && (async (dir) => filmPictures(browser, dir, await Promise.all(r.pictures.map((p) => file(r.name, p))))),
    r.notebooks.length && (async (dir) => {
      const found = await charts(r);
      if (found.length < 2) throw new Error("fewer than two charts");
      return filmPictures(browser, dir, found);
    }),
    r.pictures.length === 1 && (async (dir) => filmPictures(browser, dir, [await file(r.name, r.pictures[0])])),
  ].filter(Boolean);
  for (const way of ways) {
    const dir = mkdtempSync(join(tmpdir(), "roll-"));
    try {
      return { ...r, film: await way(dir) };
    } catch (e) {
      console.log(`  ${r.name}: ${e.message.split("\n")[0]}, trying something else`);
    }
  }
  return null;
}

// 16:10, so prints line up side by side. A wider film gets its edge colour above and below.
const FIT = "scale=720:450:force_original_aspect_ratio=decrease,pad=720:450:(ow-iw)/2:(oh-ih)/2";
function develop(r) {
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", r.film]).toString().trim().split(",").map(Number);
  const k = Math.min(720 / w, 450 / h), x = Math.ceil((720 - w * k) / 2) + 1, y = Math.ceil((450 - h * k) / 2) + 1;
  const smear = x > 2 || y > 2 ? `,fillborders=left=${x > 2 ? x : 0}:right=${x > 2 ? x : 0}:top=${y > 2 ? y : 0}:bottom=${y > 2 ? y : 0}:mode=smear` : "";
  const gif = join(OUT, `${r.name}.gif`);
  ffmpeg("-t", "15", "-i", r.film, "-filter_complex", `fps=${FPS},${FIT}${smear},split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, gif);
  return gif;
}

// The opening frame, then the fullest ones after it.
function frames(r, count) {
  const dir = mkdtempSync(join(tmpdir(), "frames-"));
  ffmpeg("-t", "15", "-i", r.film, "-vf", `fps=1,${FIT.replaceAll("720:450", "400:250")}`, "-q:v", "6", join(dir, "%03d.jpg"));
  const all = readdirSync(dir).sort().map((f, i) => ({ i, f: join(dir, f), size: statSync(join(dir, f)).size }));
  const opening = all.find((x) => x.size > 4000) || all[0]; // skips a blank start
  const later = all.filter((x) => x.i > opening.i + 1).sort((a, b) => b.size - a.size);
  return [opening, ...later].slice(0, count).sort((a, b) => a.i - b.i).map((x) => readFileSync(x.f).toString("base64"));
}

function write(picks, all, when) {
  const cell = (r, i) => `<a href="${r.home || r.url}"><img src="${PRINTS}/${r.name}.gif" width="100%" alt="A short film of ${r.title.replace(/"/g, "")}"></a>

**${i + 1}. [${r.title}](${r.home || r.url})**<br>
${r.about}<br>
<sub>${r.home ? `[Open it](${r.home}) · ` : ""}[Code](${r.url}) · Circled for ${reasons(r)}</sub>`;
  const rows = [];
  for (let i = 1; i < picks.length; i += 2)
    rows.push(`<tr>\n${picks.slice(i, i + 2).map((r, k) => `<td width="50%" valign="top">\n\n${cell(r, i + k)}\n\n</td>`).join("\n")}\n</tr>`);
  const marks = new Map(picks.map((r, i) => [r.name, i + 1]));
  const body = `${cell(picks[0], 0)}

<table>
${rows.join("\n")}
</table>

<details>
<summary>How the script chose these</summary>

<br>

Every Monday it reads all my public repos, opens each live site to check it works, and gives points. Each pick makes the next one in the same language cost 6 points more, so the websites can't push out the machine learning. Then it films the winners: a repo's own recording if it has one, the live site if it doesn't, and its charts or screenshots if there is no site.

| | Project | Live | Work | Fresh | Tests | README | Recording | Description | Stars | Total |
| :- | :- | -: | -: | -: | -: | -: | -: | -: | -: | -: |
${[...all].sort((a, b) => b.total - a.total).map((r) => `| ${marks.get(r.name) || ""} | [${r.title}](${r.url}) | ${Object.values(r.points).join(" | ")} | **${r.total}** |`).join("\n")}

Last filmed on ${when}. The code is in [\`darkroom/\`](https://github.com/${USER}/${USER}/tree/main/darkroom).

</details>`;
  const readme = readFileSync("README.md", "utf8");
  const next = readme.replace(/(<!-- prints -->)[\s\S]*(<!-- \/prints -->)/, (_, a, b) => `${a}\n\n${body}\n\n${b}`);
  if (!next.includes(body)) throw new Error("README.md has lost its <!-- prints --> markers");
  writeFileSync("README.md", next);
}

const repos = [];
for (let page = 1, got; (got = await (await gh(`users/${USER}/repos?type=owner&per_page=100&page=${page}`)).json()).length; page++) repos.push(...got);
const open = repos.filter((r) => !r.private && !r.fork && !r.archived && !NEVER.includes(r.name));
const seen = await Promise.all(open.map(inspect));
console.log(`${seen.length} public projects`);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
const browser = await chromium.launch({ channel: "chrome" });
const shot = [], queue = [...seen.entries()];
// Three cameras at once. More than that and the films stutter.
await Promise.all([1, 2, 3].map(async () => {
  for (let next; (next = queue.shift()); ) shot[next[0]] = await shoot(browser, next[1]);
}));
await browser.close();
const filmed = shot.filter(Boolean);
const picks = pick(filmed);
if (picks.length < 4) throw new Error(`Only ${picks.length} projects could be filmed, so the README stays as it was`);

for (const r of picks) console.log(`${String(r.total).padStart(4)}  ${r.name}  ${(statSync(develop(r)).size / 1e6).toFixed(1)} MB`);

// Oldest to newest, like a real roll. Picks get two frames, and the opening one is circled.
const CELLS = 24;
const rest = filmed.filter((r) => !picks.includes(r)).sort((a, b) => b.total - a.total).slice(0, CELLS - picks.length * 2);
let spare = CELLS - picks.length * 2 - rest.length;
const roll = [...picks, ...rest].map((r) => {
  const rank = picks.indexOf(r) + 1;
  const jpgs = frames(r, rank ? 2 + (spare-- > 0 ? 1 : 0) : 1);
  return { r, cells: jpgs.map((jpg, i) => ({ name: r.title, jpg, rank: i === 0 ? rank : 0 })) };
});
const cells = roll.sort((a, b) => a.r.pushed.localeCompare(b.r.pushed)).flatMap((x) => x.cells);
const when = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const text = { name: "Dhruval Bhinsara", note: [`Filmed ${when}`, `${filmed.length} projects, ${picks.length} circled`] };
const line = "I ship iOS apps, build ML and LLM systems, and write the backends they run on.";
writeFileSync(join(OUT, "sheet.svg"), sheet(cells, { ...text, cols: 6, line: [line] }));
writeFileSync(join(OUT, "sheet-small.svg"), sheet(cells, { ...text, cols: 4, line: [line.slice(0, 42).trim(), line.slice(42).trim()] }));
write(picks, filmed, when);
console.log(`${filmed.length} filmed, ${cells.length} frames on the sheet`);
