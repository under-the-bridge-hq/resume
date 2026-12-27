# 職務経歴書

[![markdown lint](https://github.com/under-the-bridge-hq/resume/actions/workflows/lint.yaml/badge.svg)](https://github.com/under-the-bridge-hq/resume/actions/workflows/lint.yaml)
[![PDF](https://github.com/under-the-bridge-hq/resume/actions/workflows/release.yaml/badge.svg)](https://github.com/under-the-bridge-hq/resume/actions/workflows/release.yaml)
[![GitHub Pages](https://github.com/under-the-bridge-hq/resume/actions/workflows/pages.yaml/badge.svg)](https://github.com/under-the-bridge-hq/resume/actions/workflows/pages.yaml)

## ファイル

- [経歴書 Markdown](https://github.com/under-the-bridge-hq/resume/blob/main/docs/README.md)
- [GitHub Pages](https://under-the-bridge-hq.github.io/resume/)
- [PDF](https://github.com/under-the-bridge-hq/resume/releases)

## セットアップ

Node.js 24 を用意し、リポジトリのルートで実行します。PDF 生成や E2E に使う Chrome は、初回にインストールします。

```bash
npm ci
npm run setup
```

VS Code の Dev Container では、コンテナの初期設定で `npm ci` が実行されます。インストール済みの Chrome を使う場合は、実行ファイルのパスを `PUPPETEER_EXECUTABLE_PATH` に指定できます。

## ローカルプレビュー

```bash
npm run dev
```

ブラウザで <http://localhost:4000/resume/> を開きます。

## 生成と検証

```bash
npm run lint
npm run build
npm run test:e2e
```

`npm run build` で `_site/index.html`、`_site/assets/`、`_site/resume.pdf` が生成されます。HTML とアセットだけを生成する場合は `npm run build:web`、生成済み HTML を PDF に変換する場合は `npm run build:pdf` を実行します。E2E の結果は `test-artifacts/` に保存されます。

## ファイル構成

- `docs/README.md` に経歴書の本文を記述します。
- `site/styles.css` で Web と PDF のスタイルを指定します。
- `scripts/build-web.mjs` と `scripts/build-pdf.mjs` で Web と PDF を生成します。
- `scripts/e2e.mjs` で生成物を検証します。
