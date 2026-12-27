# <a href="docs/brand/README.md"><img src="web/public/favicon.svg" width="40" height="40" alt="Brand assets" align="absmiddle"></a> ty-plus

**After Effectsのプリセットとツールを、一つのワークスペースに。**  
ty-plusは、Adobe After Effects向けの無料・オープンソースのCEP拡張機能です。再利用する操作を整理し、ワークスペースをカスタマイズできます。

[![CI](https://github.com/ido-bata/ty-plus/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ido-bata/ty-plus/actions/workflows/ci.yml?query=branch%3Amain)
[![Stable release](https://img.shields.io/github/v/release/ido-bata/ty-plus?label=stable)](https://github.com/ido-bata/ty-plus/releases/latest)
[![License: MIT](https://img.shields.io/github/license/ido-bata/ty-plus)](LICENSE)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-555)](https://github.com/ido-bata/ty-plus/releases/latest)

**[公式サイト](https://ty-plus-web.ty-plus-catalog.workers.dev/)** · [最新の安定版をダウンロード](https://github.com/ido-bata/ty-plus/releases/latest) · [インストールガイド](docs/user-guide/installation.md)

**言語:** [English](README.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [简体中文](README.zh.md) · [Español](README.es.md) · [한국어](README.ko.md) · [Português](README.pt.md) · [Italiano](README.it.md) · [Русский](README.ru.md)

## ty-plusでできること

プリセットやスクリプトをタイルで管理し、ウィジェットや複数のパネルを自分の作業に合わせて配置できます。設定やワークスペースの情報はローカルに保存されます。

- **プリセットとスクリプト：** よく使うAfter Effectsの操作を整理して呼び出す。
- **ワークスペース：** タイル、ウィジェット、パネル配置、外観をカスタマイズ。
- **ローカル優先：** 主要機能はオフラインで利用でき、ログインやサブスクリプションは不要。
- **オンラインカタログ** 公式・コミュニティのコンテンツを Web と After Effects のパネルから探せます。Web で Google または GitHub を使ってサインインすると、自分の投稿を公開・更新・撤回できます。[カタログと投稿の使い方](docs/user-guide/online-presets/index.md)
- **更新チャンネル** 設定 → 更新で Stable・Beta・Insider を選び、配布内容を確認してから更新できます。

## インストール

1. **[最新のStableリリース](https://github.com/ido-bata/ty-plus/releases/latest)**を開きます。
2. OSに合う `ty-plus-<tag>-windows.zxp` または `ty-plus-<tag>-macos.zxp` を取得します。
3. CEP対応のZXPインストーラで導入し、After Effectsを再起動します。
4. **ウィンドウ → エクステンション → ty-plus** から開きます。

各リリースには手動導入・検証用ZIPとプラットフォーム別manifestもあります。詳細と対処方法は[インストールガイド](docs/user-guide/installation.md)を参照してください。

## 対応環境と既知の制約

- **Windows x64 / macOS** CEP に対応した Adobe After Effects が必要です。v0.14.0 で確認した環境と操作は検証記録に掲載します。[v0.14.0 検証記録](docs/verification/release-candidate-0-14-0.md)
- **Windows：** ネイティブworkerはAuthenticode未署名です。Smart App Controlが有効な環境では起動がブロックされます。導入のためにOSの保護機能を無効化しないでください。
- **macOS** ネイティブワーカーは Developer ID で署名しています。**公証は未実施**です。隔離属性や OS のセキュリティポリシーによって起動が拒否される場合があります。
- **ZXP：** 継続利用する自己署名証明書で署名しています。ZXP署名とmacOS実行ファイルの公証は異なります。
- **Windows のダイアログ** CEPHtmlEngine が間欠的にクラッシュし、After Effects を再起動するまで一部のダイアログを開けないことがあります。[既知の問題 #892](https://github.com/ido-bata/ty-plus/issues/892)

## 更新チャンネル

| チャンネル | 受信するリリース | タグ形式 |
| --- | --- | --- |
| Stable | Stableのみ | `vX.Y.Z` |
| Beta | StableとBeta | `vX.Y.Z-beta.N` |
| Insider | すべて | `vX.Y.Z-insider.N` |

[リリース一覧](https://github.com/ido-bata/ty-plus/releases) · [v0.14.0 のリリースノート](docs/operations/release-notes/0.14.0.md)

## ドキュメント・参加方法

- [ユーザーガイド](docs/user-guide/index.md) (日本語) · [インストールガイド](docs/user-guide/installation.md) (日本語)
- [不具合報告・改善提案](https://github.com/ido-bata/ty-plus/issues/new/choose)
- [開発への参加](CONTRIBUTING.md) · [セキュリティ方針](SECURITY.md)
- [CIの実際の状態](https://github.com/ido-bata/ty-plus/actions/workflows/ci.yml). バッジはGitHub Actionsの実行結果をそのまま示すもので、テスト成功を保証する表示ではありません。請求設定によるジョブ開始前の失敗は[Issue #59](https://github.com/ido-bata/ty-plus/issues/61)で追跡しています。

開発環境は `mise install` と `bun install --frozen-lockfile --ignore-scripts` から準備できます。詳しくは[貢献ガイド](CONTRIBUTING.md)を参照してください。

## ライセンス

ty-plusは[MITライセンス](LICENSE)で公開しています。第三者の素材には別途の条件が適用されます：[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
