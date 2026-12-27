import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";
import { resolveChromeExecutable, startStaticServer } from "./chrome.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const SITE_DIR = path.join(ROOT_DIR, "_site");
const SITE_PDF = path.join(SITE_DIR, "resume.pdf");
const DOCS_PDF = path.join(ROOT_DIR, "docs", "README.pdf");

export async function buildPdf() {
  if (!fs.existsSync(path.join(SITE_DIR, "index.html"))) {
    throw new Error("_site/index.html does not exist. Run `npm run build:web` first.");
  }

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
      path: SITE_PDF,
      format: "A4",
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: `
        <div style="width:100%;font-size:7.5px;color:#505e61;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:0 14mm;display:flex;justify-content:space-between;align-items:center;">
          <span>Kazuhiro Hashimoto — Curriculum Vitae</span>
          <span>https://under-the-bridge-hq.github.io/resume/</span>
        </div>`,
      footerTemplate: `
        <div style="width:100%;font-size:8px;color:#505e61;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:0 14mm;display:flex;justify-content:flex-end;align-items:center;">
          <span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
        </div>`,
    });

    fs.copyFileSync(SITE_PDF, DOCS_PDF);
    const sizeKb = (fs.statSync(SITE_PDF).size / 1024).toFixed(1);
    return { sitePdf: SITE_PDF, docsPdf: DOCS_PDF, sizeKb };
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
  console.log(`PDF generated: ${result.sitePdf} (${result.sizeKb} KB, mirrored to ${result.docsPdf})`);
}
