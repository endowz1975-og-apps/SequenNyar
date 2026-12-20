# SequenNyar（シーケンニャー）

ブロックを並べてフロー図を組み立てると、ロボットのプログラムの下書きができるブラウザアプリです。流れは自分で作って、座標の教示は現場でまかせる、という分業のための道具です。

- 使う: https://sequennyar.endowz1975.workers.dev/
- インストール不要。PCのブラウザで動き、ホーム画面に追加すればオフラインでも使えます。

![SequenNyar の画面](https://oreslab.endowz1975.workers.dev/img/sequennyar.png)

## できること

- **ブロックでフローを組む**：移動・ハンドシェイク・条件分岐・ループ・ジャンプなど。
- **FANUC・安川電機向けの下書きを生成**します（メーカーの追加も可）。
- **現場で直したプログラム（.LS／.JBI）を読み込んで**、フローに戻せます。
- **共通の命令列で書き出し**て、[T-PenNyar](https://github.com/endowz1975-og-apps/T-PenNyar) で各メーカーの書き方で表示・書き出しできます。

## ファイル（.sqnyar）

俺のアプリ（Ore-Apps）共通の保存形式です。中身は ZIP で、どのアプリのデータかを示す札（`mimetype`）と、データ本体（`manifest.json`）が入っています。読み書きの部品は `app/nyar.js` で、どのアプリも同じものを使っています。

- **すべて保存**・**メーカー設定の書き出し**は `.sqnyar`。インストールすれば、ダブルクリックで読み込めます（以前の `.json` も読めます）。
- **共通の命令列（フロー）**は、T-PenNyar で開くためのファイルなので、T-PenNyar の `.tpnyar` で書き出します。ダブルクリックすると T-PenNyar が開きます。
- メーカー設定の `.sqnyar` は、T-PenNyar の「SequenNyar のメーカー設定を読み込む」でも読めます。

> 生成されるのは教示前の下書きです。移動の座標は現場で教示する前提の仮の値のままで、構文も実機と完全に一致しない場合があります。必ず実機やシミュレータで確認してから使ってください。

## 作り方（開発者向け）

- ビルドは不要です。アプリ本体は `app/index.html`、ファイルの読み書きは `app/nyar.js`（全アプリ共通）。
- 手元で確認: `py -m http.server 8080 --directory app` → http://localhost:8080/
- 公開（Cloudflare）: `npx wrangler deploy`（`app/` を配信）
- 中身を変えたら、`app/sw.js` の `VERSION` を上げてください（オフライン用の保存が入れ替わります）。
- おまけ: 前身の「シーケンスベンチ」の頃に作った、「すべて保存」のファイル（`.sqnyar`、以前の `.json`）から下書きを作るコマンド版です（いまのアプリの書き出しでの動作は未確認）。
  - `node seqbench_to_robot.js <SequenNyar_全プログラム.sqnyar> [--program 名前] [--out 出力先.txt]`
  - `py seqbench_to_robot.py <SequenNyar_全プログラム.sqnyar> [--program 名前] [--out 出力先.txt]`

## ライセンス・クレジット

- コード: MIT License（`LICENSE`）
- 猫の画像（`assets/`）: 転用・再配布はご遠慮ください。
- FANUC・安川電機は各社の商標です。このアプリは各社とは関係のない、個人の非公式の道具です。
- プログラムを書くのは、Anthropic 社の Claude 君に丸ごとぶん投げました。
