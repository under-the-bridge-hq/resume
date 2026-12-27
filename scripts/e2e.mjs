import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFParse } from "pdf-parse";
import puppeteer from "puppeteer";
import { resolveChromeExecutable, startStaticServer } from "./chrome.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DOCS_MD = path.join(ROOT_DIR, "docs", "README.md");
const SITE_DIR = path.join(ROOT_DIR, "_site");
const SITE_PDF = path.join(SITE_DIR, "resume.pdf");
const ARTIFACTS_DIR = path.join(ROOT_DIR, "test-artifacts");

function readExpectedStructure() {
  const md = fs.readFileSync(DOCS_MD, "utf8");
  const lines = md.split(/\r?\n/);

  let sectionH1 = "";
  let sectionH2 = "";
  let sectionH3 = "";
  let caseCount = 0;
  let careerRows = 0;
  const skillGridMap = new Map();

  for (const line of lines) {
    if (line.startsWith("# ")) {
      sectionH1 = line.slice(2).trim();
      sectionH2 = "";
      sectionH3 = "";
    } else if (line.startsWith("## ")) {
      sectionH2 = line.slice(3).trim();
      sectionH3 = "";
    } else if (line.startsWith("### ")) {
      sectionH3 = line.slice(4).trim();
      if (sectionH1 === "スキル・技術スタック" && sectionH2) {
        skillGridMap.set(sectionH2, (skillGridMap.get(sectionH2) || 0) + 1);
      }
    } else if (line.startsWith("#### ") && sectionH3 === "代表事例") {
      caseCount += 1;
    } else if (
      sectionH1 === "職歴" &&
      sectionH2 === "概要" &&
      line.startsWith("|") &&
      !/^\|\s*会社\s*\|/.test(line) &&
      !/^\|\s*:?-/.test(line)
    ) {
      careerRows += 1;
    }
  }

  return {
    caseCount,
    careerRows,
    skillCardCounts: Array.from(skillGridMap.values()),
  };
}

function prepareArtifactsDir() {
  fs.rmSync(ARTIFACTS_DIR, { recursive: true, force: true });
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
}

function renderPdfPreviewsIfAvailable(pdfPath, outputDir) {
  try {
    execFileSync("pdftoppm", ["-png", "-r", "130", pdfPath, path.join(outputDir, "pdf-page")], {
      stdio: "pipe",
    });
    return {
      status: "ok",
      files: fs
        .readdirSync(outputDir)
        .filter((name) => /^pdf-page-\d+\.png$/.test(name))
        .sort(),
    };
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return { status: "missing_tool", files: [] };
    }
    throw new Error(`pdftoppm failed while rendering PDF previews: ${error.message}`);
  }
}

async function runWebChecks(browser, baseUrl) {
  const viewports = [
    { name: "desktop", width: 1280, height: 900, expectSidebar: true },
    { name: "mobile", width: 390, height: 844, expectSidebar: false },
  ];

  for (const vp of viewports) {
    const page = await browser.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const failedResponses = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 2 });
    const response = await page.goto(baseUrl, { waitUntil: "networkidle0" });
    assert.equal(response.status(), 200, `[${vp.name}] Expected HTTP 200 for ${baseUrl}`);
    await page.evaluate(() => document.fonts.ready);

    assert.deepEqual(failedResponses, [], `[${vp.name}] Failed HTTP requests`);
    assert.deepEqual(consoleErrors, [], `[${vp.name}] Unexpected console errors`);
    assert.deepEqual(pageErrors, [], `[${vp.name}] Unexpected page errors`);

    const metrics = await page.evaluate(() => {
      const html = document.documentElement;
      const bodyText = document.body.innerText;
      const sidebar = document.querySelector(".sidebar");
      const mobileToc = document.querySelector(".mobile-toc");

      const internalLinks = Array.from(document.querySelectorAll("a[href^='#']"));
      const brokenAnchors = internalLinks
        .map((a) => decodeURIComponent(a.getAttribute("href").slice(1)))
        .filter((id) => !document.getElementById(id));

      const headings = Array.from(
        document.querySelectorAll(
          ".markdown-body h1, .markdown-body h2, .markdown-body h3, .markdown-body h4",
        ),
      );
      const headingsWithLeadingEmoji = headings
        .map((h) => h.textContent.trim())
        .filter((text) => /^[\p{Extended_Pictographic}\p{Emoji_Presentation}]/u.test(text));

      const loadedFonts = Array.from(document.fonts)
        .filter((f) => f.status === "loaded")
        .map((f) => f.family);

      const tableWraps = Array.from(document.querySelectorAll(".table-wrap"));
      const tablesOutsideViewport = tableWraps.filter(
        (el) => el.getBoundingClientRect().right > html.clientWidth + 1,
      ).length;

      const cards = [...document.querySelectorAll(".case-card")];
      const caseLabels = cards.map((card) =>
        [...card.querySelectorAll(":scope > .case-blocks > .case-block")].map((block) =>
          block.querySelector(":scope > .case-body > ul > li")
            ? block.querySelector(":scope > .case-label")?.textContent.trim()
            : null,
        ),
      );

      const timelines = [...document.querySelectorAll(".career-timeline")];
      const entries = [...document.querySelectorAll(".career-timeline > .timeline-entry")];
      const skillGrids = [...document.querySelectorAll(".skill-grid")];
      const columnCount = (element) => getComputedStyle(element).gridTemplateColumns.split(" ").length;

      return {
        lang: html.lang,
        title: document.title,
        description: document.querySelector('meta[name="description"]')?.content || "",
        ogTitle: document.querySelector('meta[property="og:title"]')?.content || "",
        scrollWidth: html.scrollWidth,
        clientWidth: html.clientWidth,
        sidebarVisible: sidebar ? getComputedStyle(sidebar).display !== "none" : false,
        mobileTocVisible: mobileToc ? getComputedStyle(mobileToc).display !== "none" : false,
        caseLabels,
        roleHeadingCount: document.querySelectorAll(".role-heading").length,
        rolesInsideCases: document.querySelectorAll(".case-card .role-heading").length,
        caseColumns: [...document.querySelectorAll(".case-card .case-block")].map(columnCount),
        timelineCount: timelines.length,
        timelineEntryCount: entries.length,
        hasTimelineContent: entries.every((entry) =>
          [".timeline-period", ".timeline-company", ".timeline-role", ".table-list > li"]
            .every((selector) => entry.querySelector(selector)?.textContent.trim()),
        ),
        timelineOverflows: [...timelines, ...entries].some((element) =>
          element.scrollWidth > element.clientWidth + 1 ||
          element.getBoundingClientRect().right > html.clientWidth + 1,
        ),
        skillCardCounts: skillGrids.map((grid) => grid.querySelectorAll(":scope > .skill-card").length),
        skillColumns: skillGrids.map(columnCount),
        companyMetaCount: document.querySelectorAll(".company-meta").length,
        tablesOutsideViewport,
        brokenAnchors,
        headingsWithLeadingEmoji,
        loadedFonts: [...new Set(loadedFonts)],
        hasRawBold: /\*\*/.test(bodyText),
        hasRawToc: /\{:toc\}/.test(bodyText),
        hasFrontmatter: /layout:\s*default/.test(bodyText),
        hasSummary: bodyText.includes("職務経歴書 要約"),
        hasStrengths: bodyText.includes("3つの軸"),
        hasActivities: bodyText.includes("主な活動・実績"),
        pdfHref: document.querySelector('a[href$="resume.pdf"]')?.getAttribute("href") || "",
      };
    });

    assert.equal(metrics.lang, "ja", `[${vp.name}] lang must be ja`);
    assert.ok(metrics.title.includes("職務経歴書"), `[${vp.name}] title must include 職務経歴書`);
    assert.ok(metrics.description.length > 10, `[${vp.name}] meta description must be non-empty`);
    assert.ok(metrics.ogTitle.length > 0, `[${vp.name}] og:title must be non-empty`);
    assert.ok(
      metrics.scrollWidth <= metrics.clientWidth,
      `[${vp.name}] Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
    );
    assert.equal(
      metrics.tablesOutsideViewport,
      0,
      `[${vp.name}] Table wrapper overflows viewport width`,
    );
    const expected = readExpectedStructure();
    assert.equal(
      metrics.caseLabels.length,
      expected.caseCount,
      `[${vp.name}] Expected ${expected.caseCount} case studies matching docs/README.md`,
    );
    for (const labels of metrics.caseLabels) {
      assert.deepEqual(labels.slice(0, 2), ["課題", "支援"], `[${vp.name}] Missing case labels or list content`);
      assert.ok(
        labels.length === 3 && ["成果", "成果（支援中）"].includes(labels[2]),
        `[${vp.name}] Each case must include an outcome block`,
      );
    }
    assert.ok(metrics.roleHeadingCount > 0 && metrics.rolesInsideCases === 0, `[${vp.name}] Roles must render outside cases`);
    assert.equal(metrics.timelineCount, 1, `[${vp.name}] Expected a career timeline`);
    assert.equal(
      metrics.timelineEntryCount,
      expected.careerRows,
      `[${vp.name}] Expected ${expected.careerRows} career timeline entries matching docs/README.md`,
    );
    assert.equal(metrics.hasTimelineContent, true, `[${vp.name}] Missing career entry content`);
    assert.equal(metrics.timelineOverflows, false, `[${vp.name}] Timeline must fit horizontally`);
    assert.deepEqual(
      metrics.skillCardCounts,
      expected.skillCardCounts,
      `[${vp.name}] Expected skill grid counts matching docs/README.md`,
    );
    assert.ok(metrics.companyMetaCount > 0, `[${vp.name}] Missing company metadata`);
    const expectedColumns = vp.name === "mobile" ? 1 : 2;
    assert.ok(metrics.caseColumns.every((count) => count === expectedColumns), `[${vp.name}] Unexpected case layout`);
    assert.ok(metrics.skillColumns.every((count) => count === expectedColumns), `[${vp.name}] Unexpected skill layout`);
    assert.equal(
      metrics.sidebarVisible,
      vp.expectSidebar,
      `[${vp.name}] Unexpected sidebar visibility`,
    );
    assert.equal(
      metrics.mobileTocVisible,
      !vp.expectSidebar,
      `[${vp.name}] Unexpected mobile TOC visibility`,
    );
    assert.deepEqual(metrics.brokenAnchors, [], `[${vp.name}] Broken internal anchors`);
    assert.deepEqual(
      metrics.headingsWithLeadingEmoji,
      [],
      `[${vp.name}] Headings still contain leading emoji`,
    );
    assert.ok(
      metrics.loadedFonts.some((f) => f.includes("Noto Sans JP")),
      `[${vp.name}] Expected Noto Sans JP webfont to be loaded, got: ${metrics.loadedFonts.join(", ")}`,
    );
    assert.equal(metrics.hasRawBold, false, `[${vp.name}] Raw ** leaked into rendered text`);
    assert.equal(metrics.hasRawToc, false, `[${vp.name}] Raw {:toc} leaked into rendered text`);
    assert.equal(
      metrics.hasFrontmatter,
      false,
      `[${vp.name}] Raw frontmatter leaked into rendered text`,
    );
    assert.ok(
      metrics.hasSummary && metrics.hasStrengths && metrics.hasActivities,
      `[${vp.name}] Missing core sections`,
    );
    assert.equal(metrics.pdfHref, "./resume.pdf", `[${vp.name}] Missing ./resume.pdf download link`);

    // Verify interactive mobile TOC opens and exposes clickable links.
    if (vp.name === "mobile") {
      await page.click(".mobile-toc summary");
      const mobileTocOpen = await page.$eval(".mobile-toc", (el) => el.open);
      assert.equal(mobileTocOpen, true, "[mobile] Clicking summary must expand mobile TOC");
      await page.click(".mobile-toc summary");
    }

    // Verify PDF endpoint is reachable at /resume/resume.pdf.
    const pdfRes = await fetch(new URL("resume.pdf", baseUrl));
    assert.equal(pdfRes.status, 200, `[${vp.name}] /resume/resume.pdf must return HTTP 200`);
    assert.ok(
      (pdfRes.headers.get("content-type") || "").includes("application/pdf"),
      `[${vp.name}] /resume/resume.pdf must serve application/pdf`,
    );

    if (vp.name === "desktop") {
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "web-desktop-top.png") });
      await page.screenshot({
        path: path.join(ARTIFACTS_DIR, "web-desktop-full.png"),
        fullPage: true,
      });
    } else {
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "web-mobile-top.png") });
    }

    await page.close();
    console.log(
      `✓ Web E2E passed [${vp.name} ${vp.width}x${vp.height}] (fonts: ${metrics.loadedFonts.join(", ")})`,
    );
  }
}

async function runPdfChecks() {
  assert.ok(fs.existsSync(SITE_PDF), "_site/resume.pdf must exist");
  const buffer = fs.readFileSync(SITE_PDF);
  assert.ok(buffer.length > 20 * 1024, `PDF seems too small (${buffer.length} bytes)`);
  assert.equal(
    buffer.subarray(0, 5).toString("ascii"),
    "%PDF-",
    "PDF header must start with %PDF-",
  );

  const parser = new PDFParse({ data: buffer });
  let parsed;
  try {
    parsed = await parser.getText();
  } finally {
    await parser.destroy();
  }

  assert.ok(
    parsed.total >= 5 && parsed.total <= 14,
    `PDF page count (${parsed.total}) outside expected range [5..14]`,
  );

  // Guard against blank or almost-empty spillover pages (excluding running header/footer text).
  for (let idx = 0; idx < parsed.pages.length; idx += 1) {
    const cleaned = (parsed.pages[idx]?.text || "")
      .replace(/Kazuhiro Hashimoto — Curriculum Vitae/g, "")
      .replace(/https:\/\/under-the-bridge-hq\.github\.io\/resume\//g, "")
      .replace(/\d+\s*\/\s*\d+/g, "")
      .replace(/\s+/g, "");
    assert.ok(
      cleaned.length >= 120,
      `PDF page ${idx + 1}/${parsed.total} looks nearly empty (${cleaned.length} body chars) — adjust print spacing to avoid lonely spillover pages`,
    );
  }

  const fullText = parsed.text;
  assert.equal(/\{:toc\}/.test(fullText), false, "Raw {:toc} leaked into PDF text");
  assert.equal(/\*\*/.test(fullText), false, "Raw ** leaked into PDF text");
  assert.equal(/layout:\s*default/.test(fullText), false, "Raw frontmatter leaked into PDF text");

  const page1Text = parsed.pages[0]?.text || "";
  assert.ok(
    page1Text.includes("橋本") || page1Text.includes("Kazuhiro Hashimoto"),
    "PDF page 1 must include author name",
  );
  assert.ok(page1Text.includes("職務経歴書 要約"), "PDF page 1 must include 職務経歴書 要約");
  assert.ok(page1Text.includes("3つの軸"), "PDF page 1 must include 3つの軸（強み）");
  assert.ok(page1Text.includes("直近の主な活動"), "PDF page 1 must include recent activities");
  assert.ok(!page1Text.includes("副業支援のご案内"), "Client services must start after the cover");
  const page2Text = (parsed.pages[1]?.text || "")
    .replace(/Kazuhiro Hashimoto — Curriculum Vitae/g, "")
    .replace(/https:\/\/under-the-bridge-hq\.github\.io\/resume\//g, "")
    .trimStart();
  assert.ok(page2Text.startsWith("副業支援のご案内"), "PDF page 2 must open with client services");
  assert.ok(/主な活動[・‧]実績/.test(fullText), "PDF must include 主な活動・実績");

  fs.copyFileSync(SITE_PDF, path.join(ARTIFACTS_DIR, "resume.pdf"));
  const preview = renderPdfPreviewsIfAvailable(SITE_PDF, ARTIFACTS_DIR);
  const previewNote =
    preview.status === "ok"
      ? `${preview.files.length} PNG previews`
      : "pdftoppm not installed (skipped PNG preview)";

  console.log(
    `✓ PDF E2E passed (${parsed.total} pages, ${(buffer.length / 1024).toFixed(1)} KB, ${previewNote})`,
  );
}

prepareArtifactsDir();
const server = await startStaticServer(SITE_DIR, { basePath: "/resume", port: 0 });
let browser;

try {
  browser = await puppeteer.launch({
    executablePath: resolveChromeExecutable(),
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  await runWebChecks(browser, server.url);
  await runPdfChecks();
  console.log(`All E2E checks passed. Artifacts saved in ${ARTIFACTS_DIR}`);
} finally {
  try {
    if (browser) await browser.close();
  } finally {
    await server.close();
  }
}
