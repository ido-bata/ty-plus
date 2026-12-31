# Work Area from Selection

選択したレイヤーが収まる範囲に、開いているコンポジションのワークエリアを合わせる After Effects 用スクリプトです。カットの一部だけをプレビューしたり、ワークエリアをレンダー範囲に指定したりするときに使えます。

1. コンポジションを開き、タイムラインで対象レイヤーを選択します。
2. After Effects の［ファイル］→［スクリプト］→［スクリプトファイルを実行］で `fit-selection.jsx` を開きます。
3. ワークエリアの両端を確認します。操作全体は一度の「取り消し」で戻せます。

複数のレイヤーを選択した場合は、レイヤー間の空白を含む一つの範囲になります。コンポジション外にはみ出す分は切り詰め、両端をフレーム境界に合わせます。レイヤーの位置・長さ・キーフレーム・レンダー設定は変更しません。プレビューやレンダーの開始は利用者が操作します。

## Before / After

![Before: work area covers the whole composition. After: it covers only the selected Title and Glow layers](before-after.webp)

図はレイヤー構成の模式図です。実行前はコンポジション全体がワークエリアで、実行後は選択したレイヤー（Title In から Glow Out）の範囲に合わせられます。レイヤーのタイミングは前後で変わりません。

After Effects の ExtendScript を使い、追加のフォント・素材・プラグインは不要です。macOS・Windows を想定しており、対応バージョンの確定と実機確認はリリース候補の検証で行います。[Adobe のスクリプト実行ガイド](https://helpx.adobe.com/after-effects/desktop/automate-in-after-effects/automate-animation/scripts.html)
