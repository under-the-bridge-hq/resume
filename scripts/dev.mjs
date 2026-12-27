import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildWeb } from "./build-web.mjs";
import { startStaticServer } from "./chrome.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const SITE_DIR = path.join(ROOT_DIR, "_site");
const PORT = Number(process.env.PORT || 4000);

buildWeb();
const server = await startStaticServer(SITE_DIR, { basePath: "/resume", port: PORT });
console.log(`Preview server running at ${server.url}`);

let timer = null;
const triggerRebuild = (source) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      const result = buildWeb();
      console.log(
        `[rebuild:${source}] ${result.headingCount} headings (${new Date().toLocaleTimeString("ja-JP")})`,
      );
    } catch (error) {
      console.error(`[rebuild:${source}] failed:`, error.message);
    }
  }, 120);
};

// Watch parent directories instead of individual files so atomic editor saves
// (which replace the inode) continue triggering rebuilds on macOS and Linux.
const watchDirs = [
  { dir: path.join(ROOT_DIR, "docs"), target: "README.md" },
  { dir: path.join(ROOT_DIR, "site"), target: "styles.css" },
];

const watchers = watchDirs.map(({ dir, target }) => {
  const watcher = fs.watch(dir, (_eventType, filename) => {
    if (!filename || filename.toString() === target) {
      triggerRebuild(target);
    }
  });
  watcher.on("error", (err) => {
    console.error(`[watch:${target}] error:`, err.message);
  });
  return watcher;
});

const shutdown = async () => {
  clearTimeout(timer);
  watchers.forEach((w) => w.close());
  await server.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
