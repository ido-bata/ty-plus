# 実作品5件と Work Area の表示確認

[Web preview の配備版 `10ccad7a`](https://github.com/ido-bata/ty-plus/actions/runs/53166629989) を未ログインで撮影した。画像のない5件には作者と用途が表示され、Work Area だけに配布中の比較図が出る。[Pen の画像状態 `y0a96`](https://github.com/ido-bata/ty-plus/blob/85cd7f99409d5ef36b2af79684adb7c28240742d/docs/web-ux-1161/screens/states/media.webp) と比較するため、画像を取得できない場合と通信復帰後も同じ幅で撮影した。

| 画面 | 日本語 | 英語 |
| --- | --- | --- |
| ホーム | [390 px](ja-home-390.webp) | [1440 px](en-home-1440.webp) |
| 一覧 | [1440 px](ja-catalog-1440.webp) | [390 px](en-catalog-390.webp) |
| 比較図の通信を遮断 | [1440 px](ja-catalog-failed-1440.webp) | [390 px](en-catalog-failed-390.webp) |
| 遮断を解除して再読み込み | [1440 px](ja-catalog-recovered-1440.webp) | [390 px](en-catalog-recovered-390.webp) |
| 原典紹介の詳細 | [1440 px](ja-obs-backgroundremoval-1440.webp) | [390 px](en-obs-backgroundremoval-390.webp) |
| Work Area の詳細 | [図の取得失敗・390 px](ja-image-error-390.webp) | [通常・1440 px](en-work-area-1440.webp) |

[日本語の絞り込み欄](ja-filters-390.webp) は「プラットフォーム」の下に「すべて」が収まる。[NF-Plugins](ja-nf-plugins-390.webp) はライセンス根拠の訂正前。登録された紹介文と配布ファイルの本文は原文のまま表示している。

Windows 上の Chromium 153.0.8010.12、倍率 100% でページ全体を撮影し、寸法を変えずに可逆 WebP へ変換した。表の一覧は日英とも通常時と復帰後の画像がバイト単位で一致した。幅 390 px では最初の単発遮断で画像が残ったため、再試験で対象の画像通信を遮断し続け、リクエストの失敗と解除後の HTTP 200 を確認した。初回の原因は特定していない。

これは [#1192](https://github.com/ido-bata/ty-plus/pull/1192) のレビュー用資料で、管理者の操作や本番の動作を示すものではない。製品の配備対象には含めない。
