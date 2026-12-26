# Media Surface

この文書は、CEP panel とは別に動く補助 HTTP surface を定義する。

## 正規 source

| 役割 | path |
| --- | --- |
| dev server / HTTP entry（現状は stub） | [`scripts/lib/mediaSurfaceDevServer.ts`](../../../scripts/lib/mediaSurfaceDevServer.ts)（`src/function/media-surface` 実装時に `handleRequest` へ配線する予定） |
| YouTube page render | 未実装（stub は 503 を返す） |
| AE deploy 時の統合起動 | [`scripts/dev/ae-deploy.ts`](../../../scripts/dev/ae-deploy.ts) |

## 役割（実装予定）

現状の dev server は stub であり、全 request に 503 を返す。実装時の役割は次の通り。

- `/health` を返す
- `/media/youtube` を HTML として返す
- CEP shell 本体の外にある media 表示を補助する

## dev 導線

[`scripts/dev/ae-deploy.ts`](../../../scripts/dev/ae-deploy.ts) は media surface dev server を起動し、`TY_PLUS_MEDIA_BASE_URL` を設定してから build / install / AE launch を行う。

## 境界

- media surface は panel UI の代替ではない。
- external media 表示を CEP 本体から分離する補助プロセスである。
