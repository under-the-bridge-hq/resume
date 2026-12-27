# AGENTS.md

このリポジトリで作業する AI エージェント向けの最小契約と参照ガイド。`CLAUDE.md` は本ファイルを参照するだけで、内容は本ファイルを正とする。

## プロジェクト概要

職務経歴書を Markdown で管理し、GitHub Pages（Jekyll）で Web 公開、PDF 生成するリポジトリ。

## 参照先

- `docs/README.md` - 経歴書の本体（編集対象）
- `.agents/skills/resume-update/SKILL.md` - 経歴書の更新手順・編集ルール・訴求方針・筆者の思考スタイル（`.claude/skills/resume-update` からも同ファイルを参照）
- `.textlintrc.json` / `.markdownlint.jsonc` - 文章校正・Markdown 整形ルール
- `pdf/generate.js` - Puppeteer で Jekyll の HTML を A4 の PDF に変換するスクリプト

## 強い契約

- **事実に基づかない記載をしない**: 一次情報（リポジトリ、公開記事、本人確認）で裏付けのない実績や数値を書かない。支援内容と成果、提案と反映を区別する。
- **匿名化と秘密情報の保護**: クライアント企業の実名、非公開の具体数値（件数・金額・細目など）、認証情報や内部パスを `docs/README.md`・commit message・PR に書かない。
- **AI 帰属表記を書かない**: commit message や PR のタイトル・本文・コメントに `Co-authored-by` や AI による作成を示す表記を書かない。
- **Lint を通してから PR を出す**: `docs/README.md` を変更したら `npm run lint` がエラー 0 で通ることを確認する。編集フック（`scripts/lint-on-edit.cjs`）が動かない環境やシェル編集時は手動で実行する。

## コマンドと CI/CD

```bash
npm ci              # 依存関係インストール
npm run lint        # textlint + markdownlint
task docker:build   # Jekyll 用 Docker イメージのビルド（初回）
task serve          # Jekyll ローカルプレビュー
task build          # Jekyll HTML ビルド
npm run setup       # PDF 生成用 Chrome 導入（初回のみ）
npm run build:pdf   # A4 PDF 生成（task build 後の HTML を使用）
```

- PR では変更対象に応じて lint・Jekyll ビルド・PDF 生成を検証する。
- `main` マージで GitHub Pages を自動デプロイし、`docs/README.md` 更新時は PDF を添付した `v1.1.N` リリースを自動公開する。
