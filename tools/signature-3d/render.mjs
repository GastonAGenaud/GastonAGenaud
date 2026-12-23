// Renders the loop frame by frame in headless Chromium and encodes it as an
// animated WebP plus a still for visitors who prefer reduced motion.
//
//   node render.mjs                 full render into ../../assets
//   node render.mjs --stills DIR    a few poses as PNG, for a quick look
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const ASSETS = join(ROOT, "../../assets");
const FPS = 25;
const SECONDS = 9;
const SCALE = 2;
const OUTPUT_WIDTH = 1440; // under 6 MB, still sharp on HiDPI screens
const WORKERS = 3;
const STILL_AT = 0.02;
const RESIZE = `scale=${OUTPUT_WIDTH}:-1:flags=lanczos`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };

function serve() {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    const file = join(ROOT, path === "/" ? "index.html" : path);
    if (!file.startsWith(ROOT) || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

async function openPage(browser, url) {
  const page = await browser.newPage({ viewport: { width: 846, height: 400 }, deviceScaleFactor: SCALE });
  page.on("pageerror", (error) => { throw error; });
  page.on("console", (msg) => msg.type() === "error" && console.error(msg.text()));
  await page.goto(url);
  await page.waitForFunction("window.ready === true");
  return page;
}

async function capture(page, t, path) {
  await page.evaluate((time) => window.renderAt(time), t);
  await page.locator("#card").screenshot({ path, omitBackground: true });
}

function ffmpeg(...args) {
  const { status, stderr } = spawnSync("ffmpeg", ["-y", "-v", "error", ...args], { encoding: "utf8" });
  if (status !== 0) throw new Error(`ffmpeg failed: ${stderr}`);
}

const stillsDir = process.argv[2] === "--stills" ? process.argv[3] : null;
const server = await serve();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const url = `http://127.0.0.1:${server.address().port}/?capture`;

try {
  if (stillsDir) {
    await mkdir(stillsDir, { recursive: true });
    const page = await openPage(browser, url);
    for (const t of [0.02, 0.2, 0.27, 0.36, 0.7, 0.8]) {
      const start = Date.now();
      await capture(page, t, join(stillsDir, `t${t.toFixed(2)}.png`));
      console.log(`t=${t} ${Date.now() - start}ms`);
    }
  } else {
    const frames = FPS * SECONDS;
    const dir = await mkdtemp(join(tmpdir(), "signature-3d-"));
    let next = 0;
    await Promise.all(
      Array.from({ length: WORKERS }, async () => {
        const page = await openPage(browser, url);
        while (next < frames) {
          const i = next++;
          await capture(page, i / frames, join(dir, `${String(i).padStart(4, "0")}.png`));
        }
      }),
    );
    const still = String(Math.round(STILL_AT * frames)).padStart(4, "0");
    // Plain libwebp stores every frame whole. libwebp_anim skips blocks that
    // barely changed, which leaves ghosts in these dark gradients.
    ffmpeg("-framerate", String(FPS), "-i", join(dir, "%04d.png"), "-vf", RESIZE, "-c:v", "libwebp",
      "-quality", "50", "-compression_level", "6", "-loop", "0", join(ASSETS, "signature-3d.webp"));
    ffmpeg("-i", join(dir, `${still}.png`), "-vf", RESIZE, "-c:v", "libwebp", "-quality", "85", join(ASSETS, "signature-3d-still.webp"));
    await rm(dir, { recursive: true });
  }
} finally {
  await browser.close();
  server.close();
}
