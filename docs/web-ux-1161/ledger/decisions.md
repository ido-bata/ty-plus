# どの画面で何を決めるか

## 初めて使う人と、制作を続ける人

比較の起点は「手元の Title Rise.ffx を次のカットでも使いたい」です。最初に検索を求める案では、手元にある素材をカタログで探す必要があるように見えます。導入を常に最上段に置く案では、パネルをすでに使っている人が、探すたびに同じ案内を通ります。そこで Home の実演のそばで導入と探索を分け、単体で使えるスクリプトには導入を求めません。

Web は 1440 × 900 の先頭表示で比較します。変更前は Git 上の固定した画面を参照し、編集用ファイルには採用案だけを残しています。

| 判断 | 変更前 | 採用案と見分ける点 |
| --- | --- | --- |
| 何を入れるか | [検索が先、導入は補足リンク](https://github.com/ido-bata/ty-plus/blob/709e223e/docs/web-ux-1161/screens/viewport/home.webp) | [Home](../screens/viewport/home.webp) で制作例と導入先を同時に確認します。導入済みの人はそのまま Tools へ進みます。 |
| 作品を選べるか | [文字中心の一覧](https://github.com/ido-bata/ty-plus/blob/88aaa2ce/docs/web-ux-1161/screens/pages/tools.webp) | [Tools](../screens/viewport/tools.webp) で選択レイヤーと時間範囲を照合します。架空のダウンロード数や人気順では比較しません。 |
| 共有先から使えるか | [縦長の作品説明](https://github.com/ido-bata/ty-plus/blob/88aaa2ce/docs/web-ux-1161/screens/pages/itemWorkArea.webp) | [単体スクリプト](../screens/viewport/itemWorkArea.webp)と[パッケージ](../screens/viewport/itemEasePack.webp)で、最初に見える取得欄と必須条件を比べます。 |
| 公開前に戻れるか | [受け手とは構成が異なる要約](https://github.com/ido-bata/ty-plus/blob/709e223e/docs/web-ux-1161/screens/viewport/creator/publish.webp) | [入力](../screens/viewport/creator/publish.webp)と[共有の流れ](../screens/flows/jShare.webp)で、入力中の要約と実寸の確認先を分けます。誤りを見つけたら公開せず入力へ戻ります。 |
| つまずいたら何をするか | [手順が狭い列に分断された案](https://github.com/ido-bata/ty-plus/blob/88aaa2ce/docs/web-ux-1161/screens/pages/support.webp) | [Support](../screens/viewport/support.webp) では症状から同じ操作の再試行までを読み進めます。報告は再試行しても解消しない場合です。 |

## 参考画面のどこを採用したか

リンクの左が参照先、右がブラウザーで記録した先頭画面です。画像は 2880 × 1800 px です。画面外の操作、動画の内容、ログイン後の挙動をこの画像で確認したとは扱いません。

| 参照先・記録 | 画面上の手掛かり | 採用と棄却 |
| --- | --- | --- |
| [KBar3](https://aescripts.com/kbar/)・[画像](../references/kbar3.webp) | 横幅のほぼ半分が作品画像。隣に作者、製品名、条件、価格が並ぶ。 | Home で作例と判断を隣り合わせにします。商品画像だけでは手持ち素材の再利用が伝わらないため、適用先も示します。 |
| [Animation Composer](https://misterhorse.com/animation-composer-for-after-effects)・[画像](../references/anim-composer.webp) | 見出し直下に動画と入手のボタンが並び、その下からパネルが見える。 | Home の最初の画面で導入へ進めます。実演を動画の再生だけに委ねません。 |
| [Raycast](https://www.raycast.com/)・[画像](../references/raycast-home.webp) | 中央の短い見出しと取得ボタンに視線が集まる。ヘッダーでも取得できる。 | 本体紹介に明確な入口を置きます。毎回の取得ボタンは採らず、共通ヘッダーはアカウントへの入口に使います。 |
| [Store](https://www.raycast.com/store)・[画像](../references/raycast-store.webp) | 拡張のアイコンと大見出しの下に検索欄がある。 | Tools に検索を集約します。大きな装飾を省き、一覧で効果を比較できる面積を確保します。 |
| [Kaomoji Search](https://www.raycast.com/yalishanda/kaomoji-search)・[画像](../references/kaomoji.webp) | 上端の左に概要と作者、右にインストール。下部は画面例と互換性に分かれる。 | 詳細の取得欄を上部に保ちます。ブラウザーから AE へ直接入るようには見せません。 |
| [Flow](https://aescripts.com/flow/)・[画像](../references/flow.webp) | 大きな題字の横に効果の説明とライセンス選択がある。 | 取得条件を作品の近くに置き、題字の代わりに動きの違いを示します。課金と数量の選択は不要です。 |
| [OBS Download](https://obsproject.com/download)・[画像](../references/obs-download.webp) | OS が大きく、選択中の OS と配布物の対応が分かる。 | [導入](../screens/viewport/getTyPlus.webp)では OS を選んでから配布物を選びます。別の OS のファイルを同列に並べません。 |
| [Quick Start](https://obsproject.com/kb/quick-start-guide)・[画像](../references/obs-quickstart.webp) | 手順の見出し、図、本文が近く、右に目次がある。 | [Docs](../screens/viewport/docs.webp) で手順と確認点を組にします。取得を終点にしません。 |
| [Troubleshooting](https://obsproject.com/kb/encoding-performance-troubleshooting)・[画像](../references/obs-troubleshoot.webp) | 症状が疑問文で並び、右の目次から該当箇所を選べる。 | Support はエラー番号より症状を先にします。報告の前に試す操作を示します。 |
| [Your first itch.io page](https://itch.io/docs/creators/getting-started)・[画像](../references/itch-page.webp) | 左の章一覧と本文の目次で、管理、入力、ファイル、公開範囲が分かれる。 | [管理](../screens/viewport/creator/dashboard.webp)から新規投稿を分離します。参考にしたのは公開ガイドで、非公開の管理画面ではありません。 |

## Web と AE ドックで共有する範囲

色、余白、文字、図記号、フォーカスと選択の区別、取得失敗時に残す情報は共通です。Web の一覧は説明と作者を読んで選ぶ場所です。AE のタイルは作業対象を見ながら使うため、名称、短い動作名、状態に絞ります。横長の作品画像は一覧で切り抜き、説明に必要な全体図は枠内に収めます。読み込み中の面積を保ち、失敗時には Web では説明と取得先、ドックでは名前や種別を残します。

[通常](../screens/dock/workspace.webp)と[配置編集](../screens/dock/layout.webp)で同じ座標を使います。通常は実行、編集では配置の選択です。配置の編集欄を常に表示する案は、制作中にも数値や削除操作を露出し、選択と実行の違いが分かりにくいため採りません。幅が余る場合はタイルを拡大せず、対象の詳細とプレビューを隣に出します。
