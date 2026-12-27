# ty-plus のマーク

[採用原図](../../web/public/ty-plus.svg) は #1132 で選定した中央案。小サイズでも同じパスと偶奇規則を使う。#1139 で調べた参照先を以下に示す。

| 表示先 | 参照と確認 |
| --- | --- |
| Web | ヘッダー・フッターは `web/src/components/SiteMark.tsx`。ブラウザタブは `web/public/favicon.svg`。後者の背景と余白は OS の明暗両方で輪郭を保つためのもの。 |
| CEP | ルートの `cep.config.ts` がパネル 1〜5 とモデルレスの共通設定。Normal / RollOver は `public/brand/dark.png`、DarkNormal / DarkRollOver は `light.png`。Vite がバンドル直下の brand にコピーする。表示位置はホストが決める。 |
| ネイティブパネル | `native/panel/src/ui/navigation.rs` が共通の操作列の末尾で `mark.rs` を描画する。テーマの前景色を使う。ボタンやショートカットは割り当てない。 |
| Windows MSVC | worker、runtime、CLI の Cargo.toml が共通の build.rs を使い、リンク時に RT_GROUP_ICON と 16〜256 px の RT_ICON 10 枚を付加する。配布時のハッシュ計算・署名より前に完結する。 |
| macOS | 現行の開発パネルは AE の AppKit ビュー。独立した .app、Dock、トレイ、専用インストーラーの定義はない。コマンドラインの補助プロセスや AE のアプリアイコンは変更しない。 |

プリセット、グループ、タイル、機能ボタン、カタログ商品はユーザー資産または操作の識別に使うため対象外。将来独立したアプリを追加するときは同じ原図を使う。

## 更新と検証

1. 原図、SiteMark、favicon のパスを合わせる。ルートで Node 22 以降と Inkscape を使い `node rust/branding/generate.mjs` を実行する。PNG 2 点、Windows リソース、CPUI のパスをまとめてコミットする。
2. `bun run build` の後で `bun run check:cep-artifacts` を実行し、XML の参照と同梱ファイルを照合する。`bash native/check.sh` で 240 / 360 / 600 px、1x / 2x の操作領域を確認する。
3. リリース候補では AE の明暗テーマ、パネルの折りたたみ、Windows Explorer での表示を実機で確認する。ビルド成功だけではホスト側の表示を判定できない。
