# ty-plus の利用の流れ

[全体ボード](screens/flows-all.webp) ｜ [現物と設計](observed/README.md) ｜ [通知と復帰](observed/routing.md) ｜ [Pencil](ty-plus.pen)

## 作品をたどる、渡す、守る：独立した動線

検索・詳細・申立て・環境管理は互いに依存せず、どれか一つだけで完結します。実際の画面を参照にしたボードで追えます。いずれも提案を含む設計図で、稼働中の導線を示すものではありません（[#1180](https://github.com/ido-bata/ty-plus/issues/1180)・[#1181](https://github.com/ido-bata/ty-plus/issues/1181)・[#1182](https://github.com/ido-bata/ty-plus/issues/1182)）。

- [探す：一覧から詳細へ](screens/flows/sharing/discover.webp)（個別：[検索一覧](screens/pages/tools.webp)、[ソフトで絞る](screens/pages/browse/filterBySoftware.webp)、[作者で探す](screens/pages/browse/searchByAuthor.webp)、[Work Area 詳細](screens/pages/itemWorkArea.webp)、[HL_Blobox 詳細](screens/pages/browse/itemBlobox.webp)。取得は[送信](screens/pages/states/downloadStarted.webp)と[失敗時の再試行](screens/pages/states/downloadRetry.webp)を分けて示します）
- [掲載：投稿から公開詳細まで](screens/flows/sharing/submission.webp)（個別：[Publish](screens/pages/publish.webp)、[第三者紹介](screens/pages/submission/introductionNew.webp)、[公開=ログアウト一致](screens/pages/submission/distribution.webp)）
- [権利：申立てから復帰・撤回まで](screens/flows/sharing/rights.webp)（個別：[申立て入口](screens/pages/rights/entry.webp)、[申立てフォーム](screens/pages/rights/claim.webp)、[保留](screens/pages/rights/hold.webp)、[結果](screens/pages/rights/outcome.webp)）
- [環境：導入管理と別 PC の照合](screens/flows/sharing/env.webp)（個別：[導入済み](screens/pages/env/installed.webp)、[照合](screens/pages/env/compare.webp)、[版衝突](screens/pages/env/projectConflict.webp)）

仕様の裏付けは[能力表](screens/flows/spec/capability.webp)、[定義の最小例](screens/flows/spec/definitions.webp)、[規約との整合](screens/flows/spec/legal.webp)、[通知の経路](screens/flows/spec/notifications.webp)に分けています。

[字幕のフェード](screens/panel/offlineFade.webp)は AE の選択だけで完結します。[手持ちの FFX を登録](screens/flows/jFirst.webp)した後は、[Presets で配置](screens/panel/localFfx.webp)します。空きがなくても登録をやり直す必要はありません。[Preset Library](screens/panel/cepLibrary.webp) は Web からの要求がなくても利用でき、導入後に閉じても実行されません。

## J-first：Opening に使ったプリセットを Credits でも使う

[Features](screens/viewport/utility/features.webp) から [配布版](screens/pages/getTyPlus.webp) に進み、使う OS の CEP 拡張を導入します。AE で **Window → Extensions → ty-plus** を開き、[初回設定](screens/cep/welcome.webp)で言語と書き込み可能な保存先を選びます。すでに配置済みなら、以下の「適用」から始めます。

| 配布 CEP | 操作 | 結果と次の操作 |
| --- | --- | --- |
| 登録 | コントロールパネルの追加、または[右クリック](screens/cep/commands.webp)から Local Preset を選び、[ファイル](screens/dialogs/picker.webp)で `Title Rise.ffx` と名前を指定して保存。 | 登録は実行ではありません。すでにタイルがあるなら配置を重ねません。 |
| 配置 | 未配置なら[プリセット一覧](screens/dialogs/browser.webp)から登録した素材を選び、使う面に置きます。 | [作業面](screens/cep/grid.webp)にタイルが残ります。 |
| 適用 | Opening のタイトルレイヤーを選択し、配置した単独の FFX タイルを 1 回クリック。 | コンポを再生し、タイトルが現れる位置とタイミングを確認します。 |
| 再利用 | Credits に切り替え、対象レイヤーを選んで同じタイルを 1 回クリック。 | 登録や配置をやり直さず、Credits 側の結果を再生して確認します。 |

操作の根拠は[起動手順](../user-guide/getting-started.md)と[配布版のクリック処理](https://github.com/ido-bata/ty-plus/blob/46b1a91b951d7d30a9679e6dddbab15ae80f0605/src/management/workspace/events/handler.ts#L1312-L1339)です。[以前の実機記録](../user-guide/presets/index.md)にはダブルクリックとありますが、配布版でグループに属さないタイルは修飾キーなしのクリックで実行します。グループの展開や Ctrl/Cmd での選択とは別です。Title Rise は説明用の素材で、図は AE の撮影ではありません。

**Native の別経路**：[空の作業面](observed/native/setup/unused.webp) → [手持ちの FFX を確認](observed/native/local/review-file.webp) → [コピーして登録](observed/native/local/registered-file.webp) → [配置を表示](observed/native/local/on-board.webp)。[対象を選び](observed/native/local/select-layers.webp)、[レイヤー 7](observed/native/local/arrival-7.webp) と [9](observed/native/local/arrival-9.webp) に順に適用した入力試験です。選択と適用は別操作です。配布 ZXP からこのドックには移動しません。

### 同じ操作をどこで確かめるか

| 共通の判断 | 画面での確かめ方 | 別の結果になる場合 |
| --- | --- | --- |
| 作品の URL は版や検索条件を固定しない | [共有先](screens/pages/browse/sharedLink.webp)から作品だけを開く。コピーできなくてもアドレスを選べる | 外部の [HL_Blobox](screens/pages/browse/itemBlobox.webp) ではカタログの改訂番号ではなく配布元のタグを示す。未掲載の比較例で、最初の公開件数に含めない |
| 配布元とファイル形式は別 | [GitHub Release](screens/pages/creator/github.webp) も ZIP。タグは取得先の指定に使い、配布版は中身から読む | [原典紹介](screens/pages/submission/introductionNew.webp)では ZIP を求めない。再配布の許諾を次の版に持ち越さない |
| 掲載の状態と版の状態は別 | [新版](screens/pages/workbench/new-version.webp)でも現行版を見比べられる。[競合](screens/pages/owner/version-conflict.webp)したら公開できない | [旧版停止](screens/pages/workbench/retired-version.webp)で現行版は止まらない。下書きと撤回済みの画面には取得可能な公開履歴を出さない |
| 申立ての対象は詳細から引き継ぐ | [上段は無断転載、下段は訂正と本人管理](screens/flows/sharing/rights.webp)。訂正だけなら管理権限の証明を求めない | 受付は移管でも撤回でもない。保留の対象は該当版の配信で、手元のコピーは消さない |
| 一致した案件要件には操作が要らない | [照合](screens/pages/env/compare.webp)では不足と版違いを先に確認。合っていればそのまま閉じる | ホストがない場合や取得不能の版には一括導入を出さない。定義外のファイルは削除しない |

[J-first の画面を見る](screens/flows/jFirst.webp)

## 選んだレイヤーの区間だけをプレビューする

[検索から別カットでの再利用まで](screens/flows/workarea.webp)

サイト内で探す場合は [Tools](screens/viewport/tools.webp) に `work` と入力し、[検索結果](screens/viewport/browse/search.webp)のタイトルを開きます。共有リンクを受け取った人は、直接 [Work Area from Selection](screens/viewport/itemWorkArea.webp) に進みます。どちらもログインやパネルの導入は不要です。

図では Title と Glow を選び、背景と粒子は選びません。レイヤー自体は動かさず、再生区間だけを絞る用途なら `fit-selection.jsx` を取得します。Web での操作はここまでです。

AE のコンポジションで対象を選び、**File → Scripts → Run Script File** から取得したファイルを開きます。タイムラインの作業範囲が Title の In 点から Glow の Out 点までに変わったことを確認し、プレビューします。別のカットでは対象を選び直し、手元の同じファイルを実行します。選択が違っていた場合も再取得は不要です。

## J-share：受け手が見るページを確かめてから共有する

公開する人は [New submission](screens/viewport/creator/publish.webp) で作者との関係と掲載範囲を選んでから、配布する場合だけ[手元の ZIP](screens/pages/creator/archive-fixed.webp)か [GitHub Release の ZIP](screens/pages/creator/github.webp) を選びます。**Review public preview** で[受け手が見る画面](screens/viewport/review/preview.webp)を確認し、必要なら編集に戻ります。非公開のプレビューからはインストールできません。公開が完了したら **Copy public link** で[共有リンク](screens/pages/creator/copied.webp)を取ります。

既存の投稿は [Packages](screens/pages/system/dashboard.webp) で探し、[個別管理](screens/pages/manage.webp)の履歴から新しい版を作ります。下書きの編集も個別管理で行います。旧版だけを[提供停止](screens/pages/workbench/retire-version.webp)しても、[現在の版は利用できます](screens/pages/workbench/retired-version.webp)。

受け手は[公開詳細](screens/viewport/itemEasePack.webp)とリンクだけで完結します。パネルを持っている場合だけ **Open in ty-plus** を選べ、[パネルの確認待ち](screens/pages/states/item-pending.webp)や[同じ版の再試行](screens/pages/states/item-retry.webp)は、詳細ページの取得欄に表示します。CEP への引き渡しは任意の追加経路です。

[CEP の画面](screens/flows/panel-handoff.webp)で `@kana-mori` の Ease Curve Pack `v0.1.0` と導入先を確認し、**Install** を選びます。次に **Presets** から `Title Settle.ffx` を選び、ワークスペースに配置します。導入済みなら同じ版を開き、提供停止・期限切れ・非互換なら別の版に切り替えません。この経路は静止画による提案です。

**Native の別経路**では [Library → Online](screens/dock/online.webp) で Studio fade を選び、取得先を確認して登録します。配置と適用は別の操作です。Web からの引き渡し先は CEP です。

[J-share の画面を見る](screens/flows/jShare.webp)

## J-recover：検索条件を保ったまま再試行する

[Tools に接続できない状態](screens/viewport/states/toolsOffline.webp)でも、入力した `work` は残します。**Retry search** で[同じ条件の結果](screens/viewport/utility/restored.webp)に戻り、Work Area from Selection の詳細からダウンロードを続けます。その間もローカルのプリセットは使えます。

[投稿時にサインインが中断された場合](screens/pages/creator/signin-failed.webp)は再認証して Publish に戻ります。公開ツールの閲覧や取得は、サインインの成否にかかわらず可能です。

CEP パネルが表示されない場合は、[Support](screens/viewport/support.webp) で拡張の配置場所を確かめ、After Effects を終了して起動し直します。**Window → Extensions → ty-plus** から同じ作業面を開きます。それでも表示されなければ、OS と After Effects の版、試した手順を報告します。

[パネルが開かない場合の報告例](screens/viewport/utility/support-next.webp)では、送信前に環境と症状を確認します。下書きから GitHub に移り、本人が送信します。

[J-recover の画面を見る](screens/flows/jRecover.webp)

## native Dock：取得・登録と実行には別々の承認が必要

[Packages ボード](screens/flows/packages.webp)では、ダウンロード、インストール、削除をそれぞれ確定します。保存済みの版を確認できないときは削除や実行に進まず、同じ版を探して検証し直すか、旧版を保持したまま新版を入れます。ライブラリーにコピーしたファイルはインストール済みの版を削除しても残ります。スクリプトを実行するときは、取得時の承認を流用せず、内容と After Effects の対象を改めて確認します。
