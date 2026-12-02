# AIx Daily (v1)

AI・研究・スタートアップ等の公開メタデータを収集・分析し、研究目的で可視化するウェブサイト。
既存の claude.ai 上の「AIx Daily」アーティファクトとは別の、独立した新規プロダクトです。

- フロントエンド: `packages/web`（Vue 3 + Vuetify + TypeScript + Vite）
- バックエンド: Firebase（Firestore / Cloud Functions / Auth, Google Sign-In のみ）
- LLM: Gemini のみ（Claudeは使用しない）

## v1 のスコープ

- 電話番号（SMS OTP）でサインアップ。サインイン後はさらに電話番号・メールリンク・Googleのいずれかでサインイン可（誰でも無料機能を利用可）
- `y@aix.sc` のみが見えるAdmin画面から、個別のメールアドレスにプライベート機能を開放
- 決済（Stripe/PayPay、ドネーション）は実装しない（v2で追加予定。`legal/TERMS.md` 4.1参照）

## ディレクトリ

```
legal/            利用規約・プライバシーポリシー・特定商取引法（v2用、現時点は未使用）
packages/web/     フロントエンド（Vue 3 + Vuetify）
functions/        Cloud Functions（電話番号サインアップのみを強制するブロッキング関数、Gemini呼び出し）
firestore.rules   Firestoreセキュリティルール（オンボーディング＋Admin承認モデル）
```

## 環境

Firebaseプロジェクトは dev/prod を分離していますが、**クロール・収集した研究データ（digests等のコンテンツ）とそのデータベースは `aix-daily-prod` 1つに共有**します（定期クロールを二重に走らせないため）。ユーザーデータ（Auth・Admin許可リスト・保存した記事）は、dev/prodそれぞれ独立して持ちます。

| alias | project id | 用途 | コンテンツDB | ユーザーDB |
|---|---|---|---|---|
| dev | `aix-daily-dev` | 開発・動作確認 | aix-daily-prodを読む（公開read） | 独自（テスト用） |
| prod | `aix-daily-prod` | 本番（`daily.aix.sc`） | 自分自身（書き込みはCloud Functionsのみ） | 独自（本番） |

```bash
firebase use dev     # 以降の firebase コマンドは aix-daily-dev に対して実行される
firebase use prod    # 本番環境に切り替え
```

定期クロール用のCloud Functions（HN・Literature・People等、今後移植予定）は **`aix-daily-prod` にのみデプロイ**してください。dev にデプロイすると同じ外部ソースへのクロールが二重に走ってしまいます。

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
