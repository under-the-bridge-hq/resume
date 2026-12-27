import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DOCS_MD = path.join(ROOT_DIR, "docs", "README.md");
const STYLES_SRC = path.join(ROOT_DIR, "site", "styles.css");
const SITE_DIR = path.join(ROOT_DIR, "_site");
const ASSETS_DIR = path.join(SITE_DIR, "assets");
const FONTS_DIR = path.join(ASSETS_DIR, "fonts");
const FONTSOURCE_DIR = path.join(ROOT_DIR, "node_modules", "@fontsource", "noto-sans-jp");

const SITE_META = {
  nameJa: "橋本 和宏",
  nameEn: "Kazuhiro Hashimoto",
  title: "職務経歴書 — 橋本 和宏（Kazuhiro Hashimoto）",
  role: "Agent Harness Group Manager（株式会社タイミー） / 代表（合同会社Under The Bridge）",
  description:
    "Platform Engineering の実務を土台に、AIエンジニアリングの現場実装と組織マネジメントを両軸で担う橋本和宏の職務経歴書。",
  siteUrl: "https://under-the-bridge-hq.github.io/resume/",
  links: [
    { label: "Under The Bridge", href: "https://under-the-bridge.co.jp/" },
    { label: "GitHub", href: "https://github.com/under-the-bridge-hq" },
    { label: "X", href: "https://x.com/kaz_utb" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/kaz-under-the-bridge/" },
  ],
};

function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function stripLeadingEmoji(text) {
  return text
    .replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+/u, "")
    .trim();
}

export function slugifyHeading(text) {
  const cleaned = stripLeadingEmoji(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]/gu, "")
    .replace(/[・→←（）()「」『』【】、。,:;!?！？&/／"'`~〜.]/g, "")
    .trim()
    .replace(/\s+/g, "-");

  return cleaned || "section";
}

function getLastUpdatedDate() {
  try {
    const out = execFileSync("git", ["log", "-1", "--format=%cs", "--", "docs/README.md"], {
      cwd: ROOT_DIR,
      encoding: "utf8",
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) {
      return out;
    }
  } catch {
    // Fallback below if git metadata is unavailable.
  }
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
}

export function getBuildMeta() {
  const envVersion = (process.env.RESUME_VERSION || "").trim();
  let version = envVersion;
  if (version) {
    if (!/^(?:v\d+\.\d+\.\d+|dev)$/.test(version)) {
      throw new Error(`Invalid RESUME_VERSION: "${version}" (expected vX.Y.Z or dev)`);
    }
  } else {
    try {
      const tags = execFileSync("git", ["tag", "--list", "v1.1.*", "--sort=v:refname"], {
        cwd: ROOT_DIR,
        encoding: "utf8",
      })
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^v1\.1\.\d+$/.test(line));
      version = tags.at(-1) || "dev";
    } catch {
      version = "dev";
    }
  }

  const envDate = (process.env.RESUME_DATE || "").trim();
  if (envDate && !/^\d{4}-\d{2}-\d{2}$/.test(envDate)) {
    throw new Error(`Invalid RESUME_DATE: "${envDate}" (expected YYYY-MM-DD)`);
  }
  const generatedDate =
    envDate || new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const compactDate = generatedDate.replaceAll("-", "");
  const pdfFilename = `resume_${version}_${compactDate}.pdf`;

  return {
    version,
    generatedDate,
    compactDate,
    pdfFilename,
    lastUpdated: getLastUpdatedDate(),
  };
}

function copySelfHostedFonts() {
  fs.mkdirSync(FONTS_DIR, { recursive: true });
  const weights = ["400", "500", "700"];
  const cssParts = [];
  const copiedFiles = new Set();

  for (const weight of weights) {
    const cssPath = path.join(FONTSOURCE_DIR, `${weight}.css`);
    const rawCss = fs.readFileSync(cssPath, "utf8");
    const rewritten = rawCss.replace(/url\(\.\/files\/([^)]+)\)/g, (_match, filename) => {
      if (!copiedFiles.has(filename)) {
        fs.copyFileSync(
          path.join(FONTSOURCE_DIR, "files", filename),
          path.join(FONTS_DIR, filename),
        );
        copiedFiles.add(filename);
      }
      return `url(./fonts/${filename})`;
    });
    cssParts.push(rewritten);
  }

  fs.writeFileSync(path.join(ASSETS_DIR, "fonts.css"), cssParts.join("\n"), "utf8");
  return copiedFiles.size;
}

function renderCareerTimeline(table, inner) {
  const headers = Array.from(inner.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g), (match) =>
    match[1].replace(/<[^>]+>/g, "").trim(),
  );
  const isCareerTable =
    headers.length === 4 && headers[0].includes("会社") && headers[2].includes("期間");
  if (!isCareerTable) {
    return `<div class="table-wrap">${table}</div>`;
  }

  const body = inner.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] || "";
  const inlineBreak = /<br\s*\/?>/gi;
  let company = "";
  const entries = Array.from(body.matchAll(/<tr>([\s\S]*?)<\/tr>/g), ([, row]) => {
    const [name, role, period, work] = Array.from(
      row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g),
      (match) => match[1].trim(),
    );
    if (name) company = name;
    const rawItems = /^-\s*/.test(work)
      ? work.split(/<br\s*\/?>\s*(?=-\s*)/i)
      : work.split(/<br\s*\/?>/i);
    const items = rawItems
      .map((line) => line.trim().replace(/^-\s*/, ""))
      .filter(Boolean)
      .map((line) => `<li>${line}</li>`)
      .join("");
    return `<li class="timeline-entry">
      <div class="timeline-meta">
        <p class="timeline-period">${period.replace(inlineBreak, " ")}</p>
        <p class="timeline-company${name ? "" : " is-continuation"}">${company.replace(inlineBreak, " ")}</p>
        <p class="timeline-role">${role.replace(inlineBreak, " ")}</p>
      </div>
      <ul class="table-list">${items}</ul>
    </li>`;
  });
  return entries.length
    ? `<ol class="career-timeline" role="list">${entries.join("\n")}</ol>`
    : `<div class="table-wrap">${table}</div>`;
}

function splitTopLevelListItems(ulInnerHtml) {
  const items = [];
  const tagRegex = /<\/?(ul|ol|li)\b[^>]*>/gi;
  let depth = 0;
  let itemStart = -1;

  for (const match of ulInnerHtml.matchAll(tagRegex)) {
    const tag = match[0].toLowerCase();
    const isClose = tag.startsWith("</");
    const name = match[1].toLowerCase();

    if (name === "li" && !isClose && depth === 0) {
      itemStart = match.index + match[0].length;
      depth = 1;
    } else if (name === "li" && isClose && depth === 1) {
      items.push(ulInnerHtml.slice(itemStart, match.index).trim());
      itemStart = -1;
      depth = 0;
    } else if (depth > 0) {
      depth += isClose ? -1 : 1;
    }
  }
  return items;
}

function renderCaseBlocks(card) {
  const startMatch = card.match(/<ul>\s*<li><strong>課題[:：]<\/strong>/u);
  if (!startMatch) return card;

  const ulStart = startMatch.index;
  const tagRegex = /<\/?ul\b[^>]*>/gi;
  tagRegex.lastIndex = ulStart;
  let depth = 0;
  let ulEnd = -1;

  for (let match = tagRegex.exec(card); match !== null; match = tagRegex.exec(card)) {
    depth += match[0].startsWith("</") ? -1 : 1;
    if (depth === 0) {
      ulEnd = match.index + match[0].length;
      break;
    }
  }
  if (ulEnd === -1) return card;

  const ulInner = card.slice(ulStart + 4, ulEnd - 5);
  const topItems = splitTopLevelListItems(ulInner);
  const blocks = [];

  for (const item of topItems) {
    const match = item.match(/^<strong>(課題|支援|成果(?:（支援中）)?)[:：]<\/strong>\s*([\s\S]+)$/u);
    if (!match) return card;
    blocks.push(
      `<div class="case-block"><h5 class="case-label">${match[1]}</h5><div class="case-body">${match[2].trim()}</div></div>`,
    );
  }

  return `${card.slice(0, ulStart)}<div class="case-blocks">${blocks.join("\n")}</div>${card.slice(ulEnd)}`;
}

function enhanceRenderedHtml(rawHtml) {
  let html = rawHtml.replace(/<table>([\s\S]*?)<\/table>/g, renderCareerTimeline);
  html = html.replace(
    /(<article class="case-card">)([\s\S]*?)(<\/article>)/g,
    (_match, start, card, end) => `${start}${renderCaseBlocks(card)}${end}`,
  );

  // Tag standalone social links line in summary so print/web can avoid duplicating masthead links.
  html = html.replace(
    /<p>(<a href="https:\/\/github\.com\/under-the-bridge-hq"[^>]*>GitHub<\/a> \/ <a href="https:\/\/x\.com\/kaz_utb"[^>]*>X<\/a> \/ <a href="https:\/\/www\.linkedin\.com\/in\/kaz-under-the-bridge\/"[^>]*>LinkedIn<\/a>)<\/p>/,
    '<p class="inline-social-links">$1</p>',
  );

  // Style case metadata line right under h4 (`<p><em>(...)</em></p>`) cleanly.
  html = html.replace(
    /(<h4\b[^>]*>[\s\S]*?<\/h4>\s*)<p><em>\(([^<]+)\)<\/em><\/p>/g,
    '$1<p class="case-meta">$2</p>',
  );

  html = html.replace(
    /(<h3\b[^>]*>[\s\S]*?<\/h3>\s*)<p><em>\((社員数[^<]+)\)<\/em><\/p>/g,
    '$1<p class="company-meta">$2</p>',
  );

  return html;
}

function renderTocHtml(tocItems) {
  const groups = [];
  let currentGroup = null;

  for (const item of tocItems) {
    if (item.level === 1) {
      currentGroup = { ...item, children: [] };
      groups.push(currentGroup);
    } else if (item.level === 2) {
      if (!currentGroup) {
        currentGroup = { id: "", text: "", level: 1, children: [] };
        groups.push(currentGroup);
      }
      currentGroup.children.push(item);
    }
  }

  return groups
    .map((group) => {
      const parentLink = group.id
        ? `<a class="toc-h1" href="#${escapeHtml(encodeURIComponent(group.id))}">${escapeHtml(group.text)}</a>`
        : "";
      const childrenList =
        group.children.length > 0
          ? `<ul>${group.children
              .map(
                (child) =>
                  `<li><a class="toc-h2" href="#${escapeHtml(encodeURIComponent(child.id))}">${escapeHtml(child.text)}</a></li>`,
              )
              .join("")}</ul>`
          : "";
      return `<li class="toc-group">${parentLink}${childrenList}</li>`;
    })
    .join("\n");
}

function validateRenderedHtml(html, headingIds) {
  const textOnly = html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, " ");

  const forbiddenPatterns = [
    { label: "raw Markdown bold (**)", regex: /\*\*/ },
    { label: "Kramdown {:toc}", regex: /\{:toc\}/ },
    { label: "Jekyll frontmatter (layout: default)", regex: /layout:\s*default/ },
  ];

  for (const { label, regex } of forbiddenPatterns) {
    if (regex.test(textOnly)) {
      throw new Error(`Build validation failed: found ${label} in rendered HTML.`);
    }
  }

  const allIds = new Set(headingIds);
  for (const match of html.matchAll(/\sid="([^"]+)"/g)) {
    allIds.add(match[1]);
  }

  const brokenAnchors = [];
  for (const match of html.matchAll(/href="#([^"]+)"/g)) {
    const rawTarget = match[1];
    const target = decodeURIComponent(rawTarget);
    if (!allIds.has(target) && !allIds.has(rawTarget)) {
      brokenAnchors.push(rawTarget);
    }
  }

  if (brokenAnchors.length > 0) {
    throw new Error(
      `Build validation failed: broken internal anchor link(s): ${brokenAnchors.join(", ")}`,
    );
  }
}

export function buildWeb() {
  const markdown = fs.readFileSync(DOCS_MD, "utf8");
  const { version, generatedDate, pdfFilename, lastUpdated } = getBuildMeta();

  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const fontCount = copySelfHostedFonts();
  fs.copyFileSync(STYLES_SRC, path.join(ASSETS_DIR, "styles.css"));

  const md = new MarkdownIt({
    html: true,
    linkify: false,
    typographer: false,
  });

  const headingIds = new Set();
  const tocItems = [];

  md.core.ruler.push("resume_headings", (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].type === "heading_open") {
        const level = Number(tokens[i].tag.slice(1));
        const inline = tokens[i + 1];
        if (!inline || inline.type !== "inline") continue;

        // Strip leading emoji from first text child for clean executive Web/PDF headings.
        if (inline.children && inline.children.length > 0) {
          for (const child of inline.children) {
            if (child.type === "text" && child.content.length > 0) {
              child.content = stripLeadingEmoji(child.content);
              break;
            }
          }
        }

        const plainText = stripLeadingEmoji(
          (inline.children || [])
            .filter((child) => child.type === "text" || child.type === "code_inline")
            .map((child) => child.content)
            .join(""),
        );

        const baseSlug = slugifyHeading(plainText);
        let id = baseSlug;
        let suffix = 1;
        while (headingIds.has(id)) {
          id = `${baseSlug}-${suffix}`;
          suffix += 1;
        }

        tokens[i].attrSet("id", id);
        headingIds.add(id);

        if (level === 1 || level === 2) {
          tocItems.push({ level, id, text: plainText });
        }
      }
    }
  });

  md.core.ruler.push("resume_case_cards", (state) => {
    const output = [];
    let inCases = false;
    let inSkills = false;
    let caseOpen = false;
    let skillOpen = false;

    const emit = (tag, className, nesting) => {
      const token = new state.Token("resume_container", tag, nesting);
      if (className) token.attrSet("class", className);
      output.push(token);
    };

    for (const [index, token] of state.tokens.entries()) {
      if (token.level === 0 && token.type === "hr") {
        if (caseOpen) emit("article", "", -1);
        if (skillOpen) {
          emit("section", "", -1);
          emit("div", "", -1);
        }
        caseOpen = false;
        skillOpen = false;
        inCases = false;
      } else if (token.level === 0 && token.type === "heading_open") {
        const level = Number(token.tag.slice(1));
        const heading = state.tokens[index + 1].content.trim();

        if (caseOpen && level <= 4) {
          emit("article", "", -1);
          caseOpen = false;
        }
        if (skillOpen && level <= 3) {
          emit("section", "", -1);
          if (level < 3) {
            emit("div", "", -1);
            skillOpen = false;
          }
        }
        if (level === 1) inSkills = heading === "スキル・技術スタック";
        if (level <= 3) inCases = level === 3 && heading === "代表事例";

        if (level === 4 && inCases) {
          emit("article", "case-card", 1);
          caseOpen = true;
        } else if (level === 4) {
          token.attrSet("class", "role-heading");
        }
        if (level === 3 && inSkills) {
          if (!skillOpen) emit("div", "skill-grid", 1);
          emit("section", "skill-card", 1);
          skillOpen = true;
        }
      }

      output.push(token);
    }

    if (caseOpen) emit("article", "", -1);
    if (skillOpen) {
      emit("section", "", -1);
      emit("div", "", -1);
    }
    state.tokens = output;
  });

  md.core.ruler.push("resume_print_groups", (state) => {
    const groups = [];
    const output = [];
    let chapter = "";
    let subsection = "";

    const openGroup = (level, className) => {
      const token = new state.Token("resume_group_open", "section", 1);
      token.attrSet("class", className);
      output.push(token);
      groups.push(level);
    };

    const closeGroups = (level) => {
      while (groups.length && groups.at(-1) >= level) {
        output.push(new state.Token("resume_group_close", "section", -1));
        groups.pop();
      }
    };

    for (const [index, token] of state.tokens.entries()) {
      if (token.level === 0 && token.type === "hr") closeGroups(1);
      if (token.level === 0 && token.type === "heading_open") {
        const level = Number(token.tag.slice(1));
        const title = state.tokens[index + 1].content.trim();
        closeGroups(level);

        if (level === 1) {
          chapter = title;
          subsection = "";
          if (title === "副業支援のご案内") openGroup(1, "services-intro");
        } else if (level === 2) {
          subsection = title;
          if (chapter === "副業支援のご案内" && title === "主な副業支援実績") {
            closeGroups(1);
            token.attrJoin("class", "support-results-heading");
          }
        } else if (level === 3) {
          if (chapter === "副業支援のご案内" && subsection === "ご支援可能な領域") {
            openGroup(3, "service-domain");
          } else if (chapter === "職歴" && subsection === "詳細") {
            const className = title.includes("（現職") ? "career-company" : "career-company is-past";
            openGroup(3, className);
          }
        }
      }
      output.push(token);
    }

    closeGroups(1);
    state.tokens = output;
  });

  const defaultLinkOpen =
    md.renderer.rules.link_open ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx].attrGet("href") || "";
    if (href.startsWith("#-")) {
      tokens[idx].attrSet("href", `#${href.slice(2)}`);
    } else if (/^https?:\/\//i.test(href)) {
      tokens[idx].attrSet("target", "_blank");
      tokens[idx].attrSet("rel", "noopener noreferrer");
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  const renderedBody = enhanceRenderedHtml(md.render(markdown));
  const tocHtml = renderTocHtml(tocItems);

  const socialLinksHtml = SITE_META.links
    .map(
      (link) =>
        `<a href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)}</a>`,
    )
    .join('<span class="sep" aria-hidden="true">/</span>');

  const fullHtml = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(SITE_META.title)}</title>
  <meta name="description" content="${escapeHtml(SITE_META.description)}">
  <link rel="canonical" href="${escapeHtml(SITE_META.siteUrl)}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="ja_JP">
  <meta property="og:title" content="${escapeHtml(SITE_META.title)}">
  <meta property="og:description" content="${escapeHtml(SITE_META.description)}">
  <meta property="og:url" content="${escapeHtml(SITE_META.siteUrl)}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(SITE_META.title)}">
  <meta name="twitter:description" content="${escapeHtml(SITE_META.description)}">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%2377364a'/%3E%3Ctext x='16' y='21.5' text-anchor='middle' font-family='sans-serif' font-size='15' font-weight='700' fill='%23ffffff'%3ECV%3C/text%3E%3C/svg%3E">
  <link rel="stylesheet" href="./assets/fonts.css">
  <link rel="stylesheet" href="./assets/styles.css">
</head>
<body>
  <a class="skip-link" href="#main-content">本文へスキップ</a>

  <header class="masthead">
    <div class="masthead-inner">
      <div class="masthead-identity">
        <p class="masthead-kicker">CURRICULUM VITAE / 職務経歴書</p>
        <div class="masthead-name-row">
          <span class="masthead-name">${escapeHtml(SITE_META.nameJa)}</span>
          <span class="masthead-name-en">${escapeHtml(SITE_META.nameEn)}</span>
        </div>
        <p class="masthead-role">${escapeHtml(SITE_META.role)}</p>
        <div class="masthead-meta">
          <nav class="masthead-links" aria-label="外部プロフィールリンク">
            ${socialLinksHtml}
          </nav>
          <span class="masthead-updated">${escapeHtml(version)} / 最終更新: ${escapeHtml(lastUpdated)}</span>
        </div>
      </div>

      <div class="masthead-actions">
        <a class="btn-primary" href="./${escapeHtml(pdfFilename)}" download="${escapeHtml(pdfFilename)}">PDF をダウンロード</a>
        <button class="btn-secondary" type="button" onclick="window.print()">印刷</button>
      </div>
    </div>
  </header>

  <div class="layout">
    <aside class="sidebar" aria-label="目次">
      <div class="sidebar-sticky">
        <p class="toc-title">目次</p>
        <nav class="toc-nav">
          <ul class="toc-list">
            ${tocHtml}
          </ul>
        </nav>
      </div>
    </aside>

    <main id="main-content" class="content">
      <details class="mobile-toc">
        <summary>目次を開く</summary>
        <nav class="toc-nav" aria-label="モバイル目次">
          <ul class="toc-list">
            ${tocHtml}
          </ul>
        </nav>
      </details>

      <div class="markdown-body">
        ${renderedBody}
      </div>

      <footer class="site-footer-web">
        <p>&copy; ${escapeHtml(SITE_META.nameEn)} &middot; <a href="https://under-the-bridge.co.jp/" target="_blank" rel="noopener noreferrer">合同会社Under The Bridge</a></p>
      </footer>
    </main>
  </div>

  <script>
    (() => {
      const links = Array.from(document.querySelectorAll(".sidebar .toc-nav a[href^='#']"));
      if (!links.length) return;
      const items = links
        .map((link) => {
          const id = decodeURIComponent(link.getAttribute("href").slice(1));
          const heading = document.getElementById(id);
          return heading ? { link, heading } : null;
        })
        .filter(Boolean);
      if (!items.length) return;

      let activeLink = null;
      let ticking = false;
      const updateActive = () => {
        ticking = false;
        const atBottom =
          window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
        let current = items[0];
        if (atBottom) {
          current = items[items.length - 1];
        } else {
          for (const item of items) {
            if (item.heading.getBoundingClientRect().top <= 120) {
              current = item;
            } else {
              break;
            }
          }
        }
        if (current.link === activeLink) return;
        if (activeLink) activeLink.classList.remove("is-active");
        current.link.classList.add("is-active");
        activeLink = current.link;
      };

      const onScroll = () => {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(updateActive);
      };

      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll, { passive: true });
      updateActive();
    })();
  </script>
</body>
</html>
`;

  validateRenderedHtml(fullHtml, headingIds);
  fs.writeFileSync(path.join(SITE_DIR, "index.html"), fullHtml, "utf8");
  fs.writeFileSync(
    path.join(SITE_DIR, "build-meta.json"),
    `${JSON.stringify({ version, generatedDate, compactDate: generatedDate.replaceAll("-", ""), pdfFilename, lastUpdated }, null, 2)}\n`,
    "utf8",
  );

  return {
    outputPath: path.join(SITE_DIR, "index.html"),
    headingCount: headingIds.size,
    tocCount: tocItems.length,
    fontCount,
    version,
    generatedDate,
    pdfFilename,
    lastUpdated,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = buildWeb();
  console.log(
    `Web built: ${result.outputPath} (${result.headingCount} headings, ${result.tocCount} TOC entries, ${result.fontCount} font subsets, updated ${result.lastUpdated})`,
  );
}
