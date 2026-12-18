# 4chan サイトプラグイン（Siki）

Siki で [4chan](https://www.4chan.org/) の板とスレッドを閲覧するためのサイトプラグインです。閲覧専用で、書き込みはできません。

> **注意**: サイトプラグインは Siki 本体と同じ権限で動作します。このプラグインが行うのは、4chan の読み取り専用の JSON API（a.4cdn.org）の取得だけです。ファイル操作や子プロセスの起動はしません（レスの画像は Siki 本体が i.4cdn.org から読み込みます）。

## 導入

Siki の「設定 › プラグイン › サイトプラグイン」の「登録一覧」から「4chan」を導入します。

以前の Siki に内蔵されていた 4chan の対応は、このプラグインに置き換わりました。

## 対応する URL

| URL | 開くもの |
| --- | --- |
| `https://boards.4chan.org/<板>/`、`…/catalog`、`…/<ページ>` | 板のスレッド一覧（カタログ） |
| `https://boards.4chan.org/<板>/thread/<番号>[/<題名>]` | スレッド |
| `…/thread/<番号>#p<レスの番号>` | スレッドの指定したレス |
| `boards.4channel.org` の同じ形の URL | boards.4chan.org の同じ板やスレッド |

## 動作

- 4chan の JSON API（`catalog.json`、`thread/<番号>.json`、`boards.json`）を読みます。
- 4chan のレスには通し番号がないため、Siki の番号（1 から）を振ります。一度保存したレスの番号は変わりません。サイトでレスが消えても、保存済みのレスと番号はそのまま残り、新しいレスは後ろに続きます。4chan のレスの番号は Siki のレスの id（`postId`）として持ち、レスへのリンク（`#p<番号>`）に使います。
- 本文のスレッド内の引用（`>>123456789`）は、引用先のレスの Siki の番号（`>>3` など）に書き換えます。Siki のポップアップと返信のツリーがそのまま使えます。消えたレスやスレッドの外への引用は `>>No.123456789` と表示します。別のスレッドや板への引用は、その URL にします。
- 画像は、本文の先頭にファイル名と大きさ、画像の URL を書きます。スレッド一覧にはサムネイルを付けます。
- 更新は `If-Modified-Since` で問い合わせ、変化がなければ取得しません。サイトから消えたスレッドは過去ログとして扱い、保存済みのレスは読めます。アーカイブ済み・締め切られたスレッドは過去ログとして表示します。

## 開発

Node.js 20 以降が必要です。

| コマンド | 内容 |
| --- | --- |
| `npm test` | `test/` の試験を実行します。手で書いた小さな JSON を使い、ネットワークには接続しません。 |
| `npm run typecheck` | TypeScript の型を検査します。 |
| `npm run build` | `dist/index.js` を作ります。 |
| `npm run validate` | ビルドしたうえで、package.json と `dist/index.js` を Siki と同じ規則で検査します。 |
| `npm run pack` | 配布用の `release/4chan-<version>.siki-site.zip` を作り、SHA-256 を表示します。 |

`v1.0.0` のようなタグを push すると、GitHub Actions（`release.yml`）が zip を作って Release に添付します。新しい版は、登録一覧（[sikiapp/siki-site-plugins](https://github.com/sikiapp/siki-site-plugins)）の `index.json` の `versions` に追加します。

SDK は npm の [`@romtenma/siki-site-plugin-sdk`](https://www.npmjs.com/package/@romtenma/siki-site-plugin-sdk) を使います。プラグインが SDK から使うのは型と `numberPosts`（`@romtenma/siki-site-plugin-sdk/numbering`）だけで、`dist/index.js` には `src/index.ts` のコードとその小さなモジュールだけが入ります。

## ライセンス

MIT
