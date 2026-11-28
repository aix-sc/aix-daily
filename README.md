# AIx Daily (v1)

AI・研究・スタートアップ等の公開メタデータを収集・分析し、研究目的で可視化するウェブサイト。
既存の claude.ai 上の「AIx Daily」アーティファクトとは別の、独立した新規プロダクトです。

- フロントエンド: `packages/web`（Vue 3 + Vuetify + TypeScript + Vite）
- バックエンド: Firebase（Firestore / Cloud Functions / Auth, Google Sign-In のみ）
- LLM: Gemini のみ（Claudeは使用しない）

## v1 のスコープ

- Google Sign-Inでログイン（誰でも無料機能を利用可）
- `y@aix.sc` のみが見えるAdmin画面から、個別のメールアドレスにプライベート機能を開放
- 決済（Stripe/PayPay、ドネーション）は実装しない（v2で追加予定。`legal/TERMS.md` 4.1参照）

## ディレクトリ

```
legal/            利用規約・プライバシーポリシー・特定商取引法（v2用、現時点は未使用）
packages/web/     フロントエンド（Vue 3 + Vuetify）
functions/        Cloud Functions（Admin allowlist操作、Gemini呼び出し）
firestore.rules   Firestoreセキュリティルール（Admin allowlistモデル）
```

## 環境

Firebaseプロジェクトは dev/prod を分離しています。

| alias | project id | 用途 |
|---|---|---|
| dev | `aix-daily-dev` | 開発・動作確認 |
| prod | `aix-daily-prod` | 本番（`daily.aix.sc`） |

```bash
firebase use dev     # 以降の firebase コマンドは aix-daily-dev に対して実行される
firebase use prod    # 本番環境に切り替え
```

## セットアップ（初回）

```bash
yarn install
cd packages/web && yarn dev
```

Firebase設定（`packages/web/.env`）は `.env.example` を参照してください。dev/prod それぞれの Firebase コンソールから Web アプリ設定を取得し、`.env.development` / `.env.production` のように分けて置くことを推奨します。

## デプロイ

```bash
firebase use prod
yarn build
firebase deploy --only hosting,firestore:rules,functions
```
