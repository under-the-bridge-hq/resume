import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFParse } from "pdf-parse";
import puppeteer from "puppeteer";
import { getBuildMeta } from "./build-web.mjs";
import { resolveChromeExecutable, startStaticServer } from "./chrome.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DOCS_MD = path.join(ROOT_DIR, "docs", "README.md");
const SITE_DIR = path.join(ROOT_DIR, "_site");
const SITE_META_JSON = path.join(SITE_DIR, "build-meta.json");
const SITE_PDF = path.join(SITE_DIR, "resume.pdf");
const ARTIFACTS_DIR = path.join(ROOT_DIR, "test-artifacts");

function readSiteBuildMeta() {
  assert.ok(fs.existsSync(SITE_META_JSON), "_site/build-meta.json must exist");
  return JSON.parse(fs.readFileSync(SITE_META_JSON, "utf8"));
}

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
        pdfHref: document.querySelector(".masthead-actions a.btn-primary")?.getAttribute("href") || "",
        pdfDownload: document.querySelector(".masthead-actions a.btn-primary")?.getAttribute("download") || "",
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
    const buildMeta = readSiteBuildMeta();
    assert.equal(
      metrics.pdfHref,
      `./${buildMeta.pdfFilename}`,
      `[${vp.name}] Missing versioned PDF href ./${buildMeta.pdfFilename}`,
    );
    assert.equal(
      metrics.pdfDownload,
      buildMeta.pdfFilename,
      `[${vp.name}] Missing versioned PDF download attribute ${buildMeta.pdfFilename}`,
    );

    // Verify desktop sidebar TOC stays pinned during scroll and highlights the exact target heading.
    if (vp.name === "desktop") {
      const scrollCheck = await page.evaluate(async () => {
        const target = document.getElementById("ご支援の条件");
        const targetTop = target ? target.getBoundingClientRect().top + window.scrollY - 20 : 2200;
        window.scrollTo({ top: targetTop, behavior: "instant" });
        await new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)),
        );
        const stickyEl = document.querySelector(".sidebar-sticky");
        const stickyRect = stickyEl.getBoundingClientRect();
        const activeLink = document.querySelector(".sidebar .toc-nav a.is-active");
        const activeHref = activeLink ? decodeURIComponent(activeLink.getAttribute("href")) : "";
        const activeRect = activeLink ? activeLink.getBoundingClientRect() : null;
        window.scrollTo({ top: 0, behavior: "instant" });
        await new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)),
        );
        return {
          activeHref,
          stickyTop: stickyRect.top,
          stickyBottom: stickyRect.bottom,
          activeVisibleInSidebar:
            Boolean(activeRect) &&
            activeRect.top >= stickyRect.top &&
            activeRect.bottom <= stickyRect.bottom,
        };
      });
      assert.ok(
        scrollCheck.stickyTop >= 0 && scrollCheck.stickyTop <= 48 && scrollCheck.stickyBottom > 100,
        `[desktop] Sidebar TOC failed to stick while scrolled (top=${scrollCheck.stickyTop}, bottom=${scrollCheck.stickyBottom})`,
      );
      assert.equal(
        scrollCheck.activeHref,
        "#ご支援の条件",
        `[desktop] Active TOC link should match scrolled heading #ご支援の条件, got "${scrollCheck.activeHref}"`,
      );
      assert.equal(
        scrollCheck.activeVisibleInSidebar,
        true,
        "[desktop] Active TOC link must remain visible inside sticky sidebar",
      );
    }

    // Verify interactive mobile TOC opens and exposes clickable links.
    if (vp.name === "mobile") {
      await page.click(".mobile-toc summary");
      const mobileTocOpen = await page.$eval(".mobile-toc", (el) => el.open);
      assert.equal(mobileTocOpen, true, "[mobile] Clicking summary must expand mobile TOC");
      await page.click(".mobile-toc summary");
    }

    // Verify both versioned PDF and stable /resume/resume.pdf alias are reachable.
    for (const pdfName of [buildMeta.pdfFilename, "resume.pdf"]) {
      const pdfRes = await fetch(new URL(pdfName, baseUrl));
      assert.equal(pdfRes.status, 200, `[${vp.name}] /resume/${pdfName} must return HTTP 200`);
      assert.ok(
        (pdfRes.headers.get("content-type") || "").includes("application/pdf"),
        `[${vp.name}] /resume/${pdfName} must serve application/pdf`,
      );
    }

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

async function inspectPrintLayout(browser, baseUrl) {
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 688, height: 1017 });
    await page.emulateMediaType("print");
    await page.goto(baseUrl, { waitUntil: "networkidle0" });
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => {
      const body = document.querySelector(".markdown-body");
      const headingSelector = "h1, h2, h3, h4";
      const contentSelector = `${headingSelector}, p, li`;
      const blocks = (root, selector) =>
        [...root.querySelectorAll(selector)].map((element) => element.innerText.trim()).filter(Boolean);
      const groups = (selector, items = contentSelector) =>
        [...body.querySelectorAll(selector)].map((group) => blocks(group, items));

      const recentHeading = [...body.querySelectorAll(":scope > h2")]
        .find((heading) => heading.innerText === "直近の主な活動");
      const recentActivities = [];
      for (let node = recentHeading?.nextElementSibling; node && node.matches("p, ul"); node = node.nextElementSibling) {
        if (node.matches("p")) recentActivities.push(node.innerText);
        else recentActivities.push(...blocks(node, "li"));
      }

      const skillHeading = [...body.querySelectorAll(":scope > h1")]
        .find((heading) => heading.innerText === "スキル・技術スタック");
      const skills = [];
      for (let node = skillHeading; node; node = node.nextElementSibling) {
        if (node !== skillHeading && node.matches("h1")) break;
        if (node.matches(contentSelector)) skills.push(node.innerText);
        else skills.push(...blocks(node, contentSelector));
      }

      const { clientWidth, scrollWidth } = document.documentElement;
      return {
        clientWidth,
        scrollWidth,
        headings: blocks(body, headingSelector),
        recentActivities,
        serviceDomains: groups(".service-domain"),
        skills,
        timelineEntries: groups(".timeline-entry", ".timeline-period, .timeline-company, .timeline-role, .table-list li"),
        currentCompanies: groups(".career-company:not(.is-past)"),
        pastCompanies: groups(".career-company.is-past"),
      };
    });
    assert.ok(
      layout.scrollWidth <= layout.clientWidth,
      `[print] Horizontal overflow: ${layout.scrollWidth} > ${layout.clientWidth}`,
    );
    return layout;
  } finally {
    await page.close();
  }
}

function normalizePdfText(text) {
  return text.normalize("NFKC").replace(/[\s\u200B\u00AD]/gu, "").replaceAll("‧", "・");
}

function checkPdfPagination(parsed, info, layout) {
  const buildMeta = readSiteBuildMeta();
  assert.ok(
    parsed.total >= 8 && parsed.total <= 12,
    `PDF page count (${parsed.total}) outside expected range [8..12]`,
  );
  assert.equal(info.pages.length, parsed.total, "Missing page dimensions");
  assert.ok(
    parsed.pages[0].text.includes(buildMeta.version) &&
      parsed.pages[0].text.includes(buildMeta.generatedDate),
    `PDF page 1 header must include version (${buildMeta.version}) and date (${buildMeta.generatedDate})`,
  );
  const headings = layout.headings.map(normalizePdfText);
  const pages = parsed.pages.map(({ text }, index) => {
    const pageNumber = index + 1;
    const rawLines = text
      .replace(
        /^Kazuhiro Hashimoto — Curriculum Vitae(?:\s*\([^)]+\))?(?:[^\S\n]+https:\/\/under-the-bridge-hq\.github\.io\/resume\/)?[^\S\n]*$/gm,
        "",
      )
      .replace(/^https:\/\/under-the-bridge-hq\.github\.io\/resume\/[^\S\n]*$/gm, "")
      .replace(new RegExp(`^\\s*${pageNumber}\\s*/\\s*${parsed.total}\\s*$`, "gm"), "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const body = normalizePdfText(rawLines.join("\n"));
    assert.ok(body.length >= 180, `PDF page ${pageNumber} has only ${body.length} body characters`);
    const lastLineNormalized = normalizePdfText(rawLines.at(-1) || "");
    const hangingHeading = headings.find((heading) => lastLineNormalized === heading);
    assert.equal(hangingHeading, undefined, `PDF page ${pageNumber} ends with an orphaned heading: ${hangingHeading}`);
    return body;
  });

  for (const { pageNumber, width, height } of info.pages) {
    assert.ok(
      Math.abs(width - 595) <= 3 && Math.abs(height - 842) <= 3,
      `PDF page ${pageNumber} is not A4 portrait: ${width} × ${height} pt`,
    );
  }
  assert.ok(
    info.pages.some(({ links }) => links.some(({ url }) => /^https?:\/\//i.test(url))),
    "PDF must contain a clickable external link",
  );

  const findPageStartingWith = (heading) =>
    pages.findIndex((body) => body.startsWith(normalizePdfText(heading))) + 1;
  const includesBlocks = (page, blocks) => {
    for (const block of blocks) {
      assert.ok(
        pages[page - 1].includes(normalizePdfText(block)),
        `PDF page ${page} is missing or splits: ${block.slice(0, 65)}`,
      );
    }
  };

  // Fixed cover & service-intro invariants (Pages 1-3).
  assert.ok(layout.recentActivities.length > 0, "Missing recent activity content in print layout");
  includesBlocks(1, ["職務経歴書 要約", "3つの軸", "直近の主な活動", ...layout.recentActivities]);
  assert.match(pages[0], /橋本|KazuhiroHashimoto/, "PDF page 1 must include author name");
  assert.ok(!pages[0].includes("副業支援のご案内"), "Client services must start after the cover");
  assert.equal(findPageStartingWith("副業支援のご案内"), 2, "PDF page 2 must begin with 副業支援のご案内");
  assert.equal(layout.serviceDomains.length, 3, "Expected three service domains");
  includesBlocks(2, ["ご支援可能な領域", ...layout.serviceDomains.flat()]);
  assert.equal(findPageStartingWith("主な副業支援実績"), 3, "PDF page 3 must begin with 主な副業支援実績");
  assert.ok(!pages[1].includes("主な副業支援実績"), "Support results must start after the service domains");

  // Dynamic single-page section invariants (resilient if earlier case studies expand by a page).
  const skillsPage = findPageStartingWith("スキル・技術スタック");
  assert.ok(skillsPage > 3, "スキル・技術スタック must start cleanly at the top of a page");
  assert.ok(layout.skills.length > 1, "Missing skill content in print layout");
  includesBlocks(skillsPage, layout.skills);

  const careerOverviewPage = findPageStartingWith("職歴");
  assert.ok(careerOverviewPage > skillsPage, "職歴 must start cleanly on a page after スキル・技術スタック");
  assert.equal(layout.timelineEntries.length, readExpectedStructure().careerRows, "Timeline entry count must match README");
  includesBlocks(careerOverviewPage, ["概要", ...layout.timelineEntries.flat()]);

  const careerDetailPage = findPageStartingWith("詳細");
  assert.ok(careerDetailPage > careerOverviewPage, "詳細 must start cleanly on a page after 職歴概要");
  assert.equal(layout.currentCompanies.length, 2, "Expected two current employers");
  includesBlocks(careerDetailPage, layout.currentCompanies.flat());

  const pastStartPage = findPageStartingWith("株式会社スクウェア・エニックス");
  assert.ok(pastStartPage > careerDetailPage, "Past employers must start cleanly on a new page after current employers");
  assert.equal(layout.pastCompanies.length, 4, "Expected four past employers");
  for (const companyBlocks of layout.pastCompanies) {
    const companyPage =
      pages.findIndex(
        (body, idx) => idx + 1 >= pastStartPage && body.includes(normalizePdfText(companyBlocks[0])),
      ) + 1;
    assert.ok(companyPage >= pastStartPage, `Past employer missing: ${companyBlocks[0]}`);
    includesBlocks(companyPage, companyBlocks);
  }
}

async function runPdfChecks(layout) {
  const buildMeta = readSiteBuildMeta();
  const versionedPdfPath = path.join(SITE_DIR, buildMeta.pdfFilename);
  assert.ok(fs.existsSync(versionedPdfPath), `_site/${buildMeta.pdfFilename} must exist`);
  assert.ok(fs.existsSync(SITE_PDF), "_site/resume.pdf must exist");
  const buffer = fs.readFileSync(versionedPdfPath);
  const aliasBuffer = fs.readFileSync(SITE_PDF);
  assert.equal(
    Buffer.compare(buffer, aliasBuffer),
    0,
    `_site/${buildMeta.pdfFilename} and _site/resume.pdf must be byte-for-byte identical`,
  );
  assert.ok(buffer.length > 20 * 1024, `PDF seems too small (${buffer.length} bytes)`);
  assert.equal(
    buffer.subarray(0, 5).toString("ascii"),
    "%PDF-",
    "PDF header must start with %PDF-",
  );

  const parser = new PDFParse({ data: buffer });
  let parsed;
  let info;
  try {
    parsed = await parser.getText();
    info = await parser.getInfo({ parsePageInfo: true });
  } finally {
    await parser.destroy();
  }

  checkPdfPagination(parsed, info, layout);

  const fullText = parsed.text;
  assert.equal(/\{:toc\}/.test(fullText), false, "Raw {:toc} leaked into PDF text");
  assert.equal(/\*\*/.test(fullText), false, "Raw ** leaked into PDF text");
  assert.equal(/layout:\s*default/.test(fullText), false, "Raw frontmatter leaked into PDF text");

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
  const printLayout = await inspectPrintLayout(browser, server.url);
  await runPdfChecks(printLayout);
  console.log(`All E2E checks passed. Artifacts saved in ${ARTIFACTS_DIR}`);
} finally {
  try {
    if (browser) await browser.close();
  } finally {
    await server.close();
  }
}
