import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";
import { getBuildMeta } from "./build-web.mjs";
import { resolveChromeExecutable, startStaticServer } from "./chrome.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const SITE_DIR = path.join(ROOT_DIR, "_site");
const SITE_META_JSON = path.join(SITE_DIR, "build-meta.json");
const SITE_PDF_ALIAS = path.join(SITE_DIR, "resume.pdf");
const DOCS_PDF = path.join(ROOT_DIR, "docs", "README.pdf");

function readSiteBuildMeta() {
  if (fs.existsSync(SITE_META_JSON)) {
    return JSON.parse(fs.readFileSync(SITE_META_JSON, "utf8"));
  }
  return getBuildMeta();
}

export async function buildPdf() {
  if (!fs.existsSync(path.join(SITE_DIR, "index.html"))) {
    throw new Error("_site/index.html does not exist. Run `npm run build:web` first.");
  }

  const { version, generatedDate, pdfFilename } = readSiteBuildMeta();
  const versionedPdf = path.join(SITE_DIR, pdfFilename);

  const server = await startStaticServer(SITE_DIR, { basePath: "/resume", port: 0 });
  const executablePath = resolveChromeExecutable();
  let browser;

  try {
    browser = await puppeteer.launch({
      executablePath,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();
    await page.goto(server.url, { waitUntil: "networkidle0" });
    await page.evaluate(() => document.fonts.ready);

    // Use ASCII in Puppeteer headerTemplate/footerTemplate because Chromium renders
    // header/footer in an isolated document without page Web Fonts (avoids tofu on CI Linux).
    await page.pdf({
      path: versionedPdf,
      format: "A4",
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: `
        <div style="width:100%;font-size:7.5px;color:#505e61;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:0 14mm;display:flex;justify-content:space-between;align-items:center;">
          <span>Kazuhiro Hashimoto — Curriculum Vitae (${version} / ${generatedDate})</span>
          <span>https://under-the-bridge-hq.github.io/resume/</span>
        </div>`,
      footerTemplate: `
        <div style="width:100%;font-size:8px;color:#505e61;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:0 14mm;display:flex;justify-content:flex-end;align-items:center;">
          <span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
        </div>`,
    });

    fs.copyFileSync(versionedPdf, SITE_PDF_ALIAS);
    fs.copyFileSync(versionedPdf, DOCS_PDF);

    // Clean stale versioned PDFs only after the new versioned PDF and aliases succeed.
    for (const name of fs.readdirSync(SITE_DIR)) {
      if (/^resume_.+\.pdf$/.test(name) && name !== pdfFilename) {
        fs.rmSync(path.join(SITE_DIR, name), { force: true });
      }
    }

    const sizeKb = (fs.statSync(versionedPdf).size / 1024).toFixed(1);
    return { versionedPdf, sitePdf: SITE_PDF_ALIAS, docsPdf: DOCS_PDF, pdfFilename, sizeKb };
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      await server.close();
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildPdf();
  console.log(
    `PDF generated: ${result.versionedPdf} (${result.sizeKb} KB, aliased to ${result.sitePdf} and ${result.docsPdf})`,
  );
}
