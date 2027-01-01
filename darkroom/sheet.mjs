// Draws the contact sheet: one animated SVG with every frame, font and pencil mark inside it.
import { readFileSync } from "node:fs";

const font = (f) => readFileSync(new URL(`./fonts/${f}.woff2`, import.meta.url)).toString("base64");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Shortens a name at a space, never inside a word.
function fit(s, max) {
  if (!s.includes(" ")) s = s.replaceAll("-", " ");
  return s.length <= max ? s : s.slice(0, max + 1).replace(/\s+\S*$/, "");
}

// The same project always gets the same wobble.
function wobble(seed) {
  let h = 7;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (amount) => ((h = (h * 1103515245 + 12345) >>> 0) / 2 ** 32 - 0.5) * 2 * amount;
}

// A loop drawn by hand: a bit more than one turn, never quite closing where it began.
function loop(cx, cy, rx, ry, w) {
  const start = -2.3 + w(0.3), pts = [];
  for (let i = 0; i <= 15; i++) {
    const a = start + (i / 15) * (Math.PI * 2 + 0.55), grow = 0.95 + (i / 15) * 0.1;
    pts.push([cx + Math.cos(a) * rx * grow + w(3), cy + Math.sin(a) * ry * grow + w(3)]);
  }
  let d = `M${pts[0].map((n) => n.toFixed(1))}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i], [nx, ny] = pts[i + 1];
    d += `Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + nx) / 2).toFixed(1)} ${((y + ny) / 2).toFixed(1)}`;
  }
  return d;
}

// frames: [{ name, jpg (base64), rank (1-7, only on the circled frame) }]
export function sheet(frames, { cols, name, line, note }) {
  const small = cols < 6, W = small ? 760 : 1200, M = small ? 22 : 34, top = small ? 212 : 196;
  const fw = (W - 2 * M - (cols - 1) * 8) / cols, fh = fw * 0.625, edge = small ? 25 : 27;
  const pitch = fh + edge * 2 + 20, rows = Math.ceil(frames.length / cols), H = top + rows * pitch + 14;
  const strips = [], marks = [];

  for (let r = 0; r < rows; r++) {
    const y = top + r * pitch, holes = Math.floor((W - 2 * M + 16) / 21);
    strips.push(`<rect x="${M - 10}" y="${y}" width="${W - 2 * M + 20}" height="${fh + edge * 2}" fill="#050505"/>`);
    for (const hy of [y + 4, y + fh + edge * 2 - 11])
      strips.push(`<path d="${Array.from({ length: holes }, (_, i) => `M${(M - 4 + i * 21).toFixed(1)} ${hy.toFixed(1)}h10v7h-10z`).join("")}" fill="#1f1c19"/>`);
    frames.slice(r * cols, (r + 1) * cols).forEach((f, c) => {
      const n = r * cols + c, x = M + c * (fw + 8), fy = y + edge;
      const same = n % cols && frames[n - 1].name === f.name;
      strips.push(`<image x="${x.toFixed(1)}" y="${fy.toFixed(1)}" width="${fw.toFixed(1)}" height="${fh.toFixed(1)}" preserveAspectRatio="xMidYMid slice" href="data:image/jpeg;base64,${f.jpg}"/>`);
      strips.push(`<text class="e" x="${x + 2}" y="${(fy - 4).toFixed(1)}">${same ? "" : esc(fit(f.name, small ? 23 : 26).toUpperCase())}</text>`);
      strips.push(`<text class="e" x="${x + 2}" y="${(fy + fh + 12).toFixed(1)}">${n + 1}</text>`);
      if (!f.rank) return;
      const t = (1.1 + f.rank * 0.42).toFixed(2), w = wobble(f.name);
      marks.push(`<path class="p" pathLength="1" style="animation-delay:${t}s" d="${loop(x + fw / 2, fy + fh / 2, fw * 0.56, fh * 0.62, w)}"/>`);
      marks.push(`<text class="m n" style="animation-delay:${(+t + 0.35).toFixed(2)}s" x="${(x + fw - 15).toFixed(1)}" y="${(fy + fh + 32).toFixed(1)}">${f.rank}</text>`);
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H.toFixed(0)}" role="img" aria-label="${esc(name)}. ${esc(line.join(" "))}">
<style>
@font-face{font-family:M;src:url(data:font/woff2;base64,${font("marker")})}
@font-face{font-family:E;src:url(data:font/woff2;base64,${font("edge")})}
.m{font-family:M,cursive;fill:#f0442c}
.n{font-size:46px;animation:show .12s both}
.l{font-family:E,sans-serif;fill:#efe9df;font-size:${small ? 27 : 25}px;letter-spacing:.2px}
.r{font-family:E,sans-serif;fill:#a79f93;font-size:${small ? 21 : 19}px;letter-spacing:.4px}
.e{font-family:E,sans-serif;fill:#e79a35;font-size:12.5px;letter-spacing:.7px}
.p{fill:none;stroke:#f0442c;stroke-width:5.5;stroke-linecap:round;stroke-dasharray:1 1.1;animation:draw .5s cubic-bezier(.5,0,.3,1) both}
.w{animation:write 1s cubic-bezier(.4,0,.5,1) .15s both}
@keyframes draw{from{stroke-dashoffset:1.05}to{stroke-dashoffset:0}}
@keyframes show{from{opacity:0}to{opacity:1}}
@keyframes write{from{clip-path:inset(-20% 100% -20% 0)}to{clip-path:inset(-20% -2% -20% 0)}}
@media (prefers-reduced-motion:reduce){.p,.n,.w{animation:none}}
</style>
<filter id="wax" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter>
<rect width="${W}" height="${H.toFixed(0)}" rx="6" fill="#12100e"/>
<g filter="url(#wax)"><text class="m w" x="${M - 2}" y="${small ? 88 : 100}" font-size="${small ? 92 : 104}">${esc(name)}</text></g>
${line.map((s, i) => `<text class="l" x="${M}" y="${(small ? 130 : 146) + i * 32}">${esc(s)}</text>`).join("")}
${small ? "" : note.map((s, i) => `<text class="r" x="${W - M}" y="${62 + i * 27}" text-anchor="end">${esc(s)}</text>`).join("")}
${strips.join("\n")}
<g filter="url(#wax)">${marks.join("\n")}</g>
</svg>`;
}
