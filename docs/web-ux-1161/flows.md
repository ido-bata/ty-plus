# 主要動線 — 公開 Web UX 再設計（#1161）

README の §7 に対応する、代表ジャーニーの詳細である。設計の自己評価は、これらのジャーニーを `.pen` の実画面でなぞって行う。

## J1: 初回利用（価値判断 → 入手 → AE での起動）

1. Home でヒーローの実画面と事実メタ（無料・対応 OS・アカウント不要）を確認する。
2. 「Download ty-plus」または「Get ty-plus」ナビから `/download` へ進む。
3. 自分の OS のカードで配布物・サイズ・注意書きを確認し、ダウンロードする。
4. 導入手順（インストーラ → AE 再起動 → Window > Extensions）を確認し、必要なら `/docs` の installation へ進む。
5. AE でパネルを開き、Home の実証帯で見た画面と同じものが動くことを確認する。

対応画面: Home → Get ty-plus → Docs（installation）。

## J2: 制作に合うものを探す（発見 → 比較 → 入手 → 利用）

1. Home のカタログ抜粋またはナビの Catalog から `/catalog` へ進む。
2. キーワードまたは種類・カテゴリで絞り込み、候補を比較する（用途・互換性・ライセンス・作者）。
3. 詳細で内容・ファイル・対応 AE を確認し、配布物をダウンロードする。
4. ty-plus 未導入なら `/download` へ、それ以外は詳細の「Use it in ty-plus」手順に従って配置・実行する。

対応画面: Home（カタログ抜粋）→ Catalog → Catalog detail → Get ty-plus。

## J3: 困りごとの解決

1. Support または Docs から症状に対応する文書へ進む（例: インストールできない → installation / troubleshooting）。
2. 解決しない場合は Issues のテンプレートへ進み、OS・AE 版・ty-plus 版・再現手順を添えて報告する。

対応画面: Support → Docs →（外部）GitHub Issues。

## J4: 制作者の公開

1. Catalog 末尾またはフッターから `/dashboard` へ進む。
2. Google / GitHub でサインインし、ZIP または GitHub Release からパッケージを公開・管理する。
3. 公開後は Catalog の消費経路で自分のエントリが見つかることを確認する。

対応画面: Catalog（末尾導線）→ Dashboard（サインイン）→ Catalog（確認）。消費ナビには含めない。
