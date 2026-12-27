# native panel UI/UX 改善の before/after 記録（#1129）

対象: `release-0-15-0` の native AE パネル（`native/panel`）。正本 Issue は
`ido-bata/ty-plus#1129`。ここでは同一条件の実画面（CPUI Offscreen レンダリング）
と操作記録の改善前後を記録する。AE 実機での確認は #1120 / #1101 の gate に委ねる。

## 記録方法

- ハーネス: `native/tiles/tests/proof/`（`#[path]` で panel の実 UI モジュールを
  取り込み、`cpui::Offscreen` で実フレームを描画する）。
- 条件: 幅 240 / 360 / 600、scale 1x / 2x。画面は chooser / presets / presets-edit /
  presets-busy / quick の 5 系統。`TY_PLUS_PROOF_TAG=before|after` と
  `TY_PLUS_CAPTURE_LAYOUT=1` で `.tmp/runs/panel-proof/` へ PPM と
  `operations-<tag>.jsonl` を出力する。
- 改善前: `release-0-15-0` @ `8a0f19fd`。改善後: 本変更を含む commit。

## issue → 変更 → 結果

| #1129 の要求 | 変更 | 結果 |
| --- | --- | --- |
| 頻度に応じた操作モデル（内部 module 数をそのまま並べない） | ツールナビを 8 個の大きな labeled button の 2/4 列 grid から、適用系→調整系→管理系の順に並べた 1 段の icon rail へ変更。label は tooltip と各画面の heading が担う | nav の占有高さが 140px→24px（`operations-*.jsonl` の `layout-metrics` で計測）。canvas 部分がその分広がる |
| 初見でラベル・アイコンの意味が分かる | icon は `IconName`（Presets=Layers, Quick=Zap, Align=AlignCenter, Fade=Droplet, Easing=PenTool, Workspace=Folder, Library=Files, Online=Globe）。accessible name と tooltip に正式名を残す。heading を持たなかった Presets / Library / Online にも nav label と同じ heading を追加し、tooltip 非依存環境での手がかりを確保 | hover で正式名が出る。全 8 画面が見出しを持つ。`presets-*` / `quick` 画面（after 再取得）で heading を確認 |
| 日常操作（preset の繰り返し適用、fade/easing の微調整→保存→再利用）の短縮 | 適用ボタンに `IconName::Play` を付与。Quick 画面の saved/named 導線は既存のまま nav が 1 段化して到達コストが下がる | `operations-after.jsonl` で select→apply-selected→double-click apply の経路を記録 |
| 失敗・キャンセル時の復帰 | workspace 操作中（preset 適用・workspace 読み込み）は status 行を表示したまま全画面を維持する。Presets / Workspace / Quick / Layers は control を busy で disabled にし、editor 系画面（Fade / Easing / Align）も `Controls::busy()` が workspace busy を含むようになり action button が disabled になる（draft の編集は継続可能、dispatch は従来どおり gate）。Library / Online は各画面固有の busy 表示を維持 | proof harness を `PanelApp::ui` と同じ busy 分岐に揃え、`presets-busy` 画面（after 再取得）で status と canvas が同時に見えることを確認。editor 画面は host 依存で offscreen 対象外、`cargo check --features e2e` と既存 test で検証。実機での体感は #1120 / #1101 待ち |
| 設定・dock 幅・theme | 幅 240/360/600 × scale 1/2 で全 control が画面内・非重複であることを `controls_fit_and_do_not_overlap_at_dock_widths` が検証 | icon rail は 240px でも 1 段に収まる（nav rect: y=0..24, 各 24px） |
| widget 編集→通常利用の区別 | layout 編集の冒頭に "Edit layout" heading を追加し、toggle label を未編集時 "Edit layout" / 編集中 "Editing layout" に変えて mode を明示 | `presets-edit` 画面（after 再取得）で heading を確認。drag 中の視覚 feedback は未変更 |

## 操作記録の比較

`operations-before.jsonl` / `operations-after.jsonl`（各 40 行前後）に、
click / double-click / apply-selected / switch-panel / open-widget /
edit-layout / layout-metrics を同じ順序で記録した。after では
`apply-selected`（Apply selected preset ボタン経由の適用）も明示的に通る。

## 検証

- `RUSTUP_TOOLCHAIN=stable cargo test`（`native/tiles`）: 全 67 test 通過。
  `navigation::tests` の layout test は icon rail 前提に更新（tool nav の
  最小幅を 24px、それ以外は従来どおり 36/64px）。
- `TY_PLUS_CAPTURE_LAYOUT=1 TY_PLUS_PROOF_TAG=after cargo test --test proof` で
  after 側の PPM / JSONL を再生成済み。

## 残る制約・未実施

- AE 実機・実 dock での表示確認は未実施（#1120 / #1101 の gate）。
- 第三者による画面・操作レビューは未実施。今回は agent 自身の before/after
  記録と layout test による機械的検証が範囲。
- busy 中の画面維持は Library / Online を除く全画面に拡大した。編集中の
  drag feedback、Library/Online 画面の個別 polish は今回の対象外。
- アイコンのみの nav は tooltip 依存のため、tooltip を出せない環境では
  各画面 heading が唯一の手がかりになる（Presets / Library / Online に
  heading を追加済み）。
