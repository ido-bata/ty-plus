# ty-plus ブランド素材

![ty-plus](../../web/public/brand/share.png)

| 用途 | 素材 |
| --- | --- |
| 拡大、印刷、ベクター編集 | [原図 SVG](../../web/public/ty-plus.svg) |
| 明るい背景の動画、資料 | [黒・透過 PNG 1024 × 1024](../../web/public/brand/black.png) |
| 暗い背景の動画、資料 | [白・透過 PNG 1024 × 1024](../../web/public/brand/white.png) |
| 正方形のプロフィール画像 | [背景付き SVG](../../web/public/favicon.svg) |
| ホーム画面 | [PNG 180 × 180](../../web/public/brand/touch.png) |
| リンク共有、告知 | [PNG 1200 × 630](../../web/public/brand/share.png) ・ [編集用 SVG](share.svg) |

マークは縦横比を固定し、中央の三角形を背景が透ける状態に保つ。正方形の枠や丸いプロフィール枠では四辺に余白を確保する。ty-plus という名前を併記するときは、読み上げが重複しないよう画像を装飾として扱う。

## 更新時

Web と CEP は `@ty-plus/ui` の BrandMark を共有する。原図のパスを変更するときは BrandMark、favicon、このディレクトリの SVG のパスと偶奇規則を合わせる。透過 PNG は原図の currentColor を黒または白にして幅 1024 px で書き出す。共有画像は Inter SemiBold を使用し、[ホーム画面用の原稿](touch.svg) とともに原寸で PNG に書き出す。

## 配布前の照合

配布用の PNG は [6 ファイルだけを個別に指定する](../../.config/media-exceptions.json)。CEP の明暗別アイコン、合成用の透過素材、ホーム画面、共有画像の出力をそのまま検査に使う。画像を更新するときは制作担当が透過部分、輪郭、文字と解像度を原図と比較し、[照合値](../../scripts/check/bundle/brand.test.ts) を同じ変更で更新する。リポジトリのルートから `bun run vitest run scripts/check/bundle/brand.test.ts` を実行し、参照先と出力がそろっていることを確認する。
