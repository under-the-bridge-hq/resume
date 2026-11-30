# 職務経歴書

[![markdown lint](https://github.com/under-the-bridge-hq/resume/actions/workflows/lint.yaml/badge.svg)](https://github.com/under-the-bridge-hq/resume/actions/workflows/lint.yaml)
[![PDF](https://github.com/under-the-bridge-hq/resume/actions/workflows/release.yaml/badge.svg)](https://github.com/under-the-bridge-hq/resume/actions/workflows/release.yaml)
[![pages-build-deploymen](https://github.com/under-the-bridge-hq/resume/actions/workflows/pages/pages-build-deployment/badge.svg)](https://github.com/under-the-bridge-hq/resume/actions/workflows/pages/pages-build-deployment)

## ファイル

- [経歴書 Markdown](https://github.com/under-the-bridge-hq/resume/blob/main/docs/README.md)
- [GitHub Pages](https://under-the-bridge-hq.github.io/resume/)
- [PDF](https://github.com/under-the-bridge-hq/resume/releases)

## セットアップ

リポジトリのルートで Node.js の依存関係をインストールします。

```bash
npm ci
```

以下の手順で `task` を使う場合は [Task をインストール](https://taskfile.dev/installation/)してください。`task install_tools` でも同じ依存関係をインストールできます。

## ローカルプレビュー

いずれかの方法でサーバーを起動し、<http://localhost:4000/resume/> を開きます。

### Docker

Docker を起動し、リポジトリのルートでイメージをビルドしてからサーバーを起動します。

```bash
task docker:build
task serve
```

### ホストの Ruby

Ruby 3.3 と Bundler を用意し、リポジトリのルートで実行します。

```bash
(cd docs && bundle install)
task serve:local
```

### Dev Container

Visual Studio Code で「Dev Containers: Reopen in Container」を実行します。初期設定で Ruby と Node.js の依存関係が入ります。コンテナのターミナルでサーバーを起動します。

```bash
cd docs
bundle exec jekyll serve --livereload --host 0.0.0.0 --baseurl /resume
```

## 編集したら

`docs/README.md` を編集したら、リポジトリのルートで文章と Markdown をチェックします。

```bash
npm run lint
```

引数なしの `task` でも同じチェックを実行できます。変更を作業ブランチにコミットし、プルリクエストを作成します。

## PDF の生成

初回はリポジトリのルートで Puppeteer 用の Chrome をインストールします。

```bash
npm run setup
```

経歴書を更新するたびに HTML をビルドしてから PDF を生成します。Docker のイメージを用意した場合は、リポジトリのルートで次を実行します。

```bash
task build
npm run build:pdf
```

ホストの Ruby を使う場合は `task build:local`、Dev Container ではリポジトリのルートから `(cd docs && bundle exec jekyll build --baseurl /resume)` で HTML をビルドできます。PDF の出力先は `docs/README.pdf` です。

Puppeteer 用の Chrome が起動しない場合は、インストール済みの Chrome の実行ファイルを `PUPPETEER_EXECUTABLE_PATH` に指定できます。macOS の例です。

```bash
PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run build:pdf
```
