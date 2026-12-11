# TOEIC トレーナー

Anki で作った TOEIC のデッキを読み込んで、Anki ではできない学習をするための Web アプリ（PWA）。
PC とスマホの両方で動き、ホーム画面に追加すればアプリとして使える。

## できること

| モード | 内容 |
|---|---|
| 練習（新規のみ） | まだ解いていない問題だけを出す。復習は混ざらない |
| 今日の復習 | 間違えた問題だけを、翌日→3日→7日→21日の間隔で出す。4回続けて正解で卒業 |
| 本番モード | リスニングはトラックを止めずに連続再生（本番と同じ解答間隔）。リーディングは75分タイマー。最後にまとめて採点 |
| シャドーイング | 音声を無音区間でフレーズに自動分割。通し／リピート（フレーズごとに止まる）／シャドーイング、速度 0.6〜1.25倍、録音して自分の声を確認 |
| 苦手 ★・メモ | 問題ごとに苦手登録と「なぜ間違えたか」のメモ。記録画面で一覧 |
| 進捗のバックアップ | 解答履歴を JSON で書き出し・取り込み（PC とスマホの間で移す） |

## 使い方

### 1. Anki からパックを書き出す（PC）

```bash
python3 exporter/export_pack.py --out ~/Desktop/toeic-pack.zip
```

Anki のコレクションを直接読む（コピーを読むので Anki が起動中でもよい）。Anki 上で直した内容がそのまま入る。

### 別の本を追加する

どの Anki ノートをどの本として書き出すかは [`exporter/books.json`](exporter/books.json) で決める。
模試以外（Part 2 集中対策のような問題集）も、設定を足すだけで載せられる。

```json
{
  "notetype": "TOEIC Listening (quiz)",
  "deck": "TOEIC::Part2集中",
  "id": "p2-drill", "title": "Part2集中対策", "section": "listening",
  "kind": "drill",
  "unitLabel": "Day",
  "titlePattern": "Day\\s*(?P<unit>\\d+)\\s+Q(?P<first>\\d+)(?:-(?P<last>\\d+))?",
  "part": 2,
  "units": { "1": "WH疑問文", "2": "Yes/No疑問文", "3": "依頼・提案" }
}
```

| 項目 | 意味 | 省略したとき |
|---|---|---|
| `notetype` / `deck` | 読むノートの種類。`deck` を付けるとそのデッキ（とその下）だけ。1つのノートタイプに複数の本が入っていても分けられる | デッキで絞らない |
| `kind` | `mock`＝模試（本番モードあり）／`drill`＝問題集（本番モードなし） | `mock` |
| `unitLabel` | 単位の呼び方（`TEST` `Day` `Unit` `章` …） | `TEST` |
| `units` | 単位ごとの名前。ホームに「Day 3 依頼・提案」のように出る | 番号だけ |
| `titlePattern` | ノートの Title から `unit` `part` `first` `last` を取り出す正規表現 | `TEST3 Part2 Q12` 形式 |
| `part` | Title にパートが書かれていない本のパート番号（0＝パートなし） | 0 |
| `partNames` / `partFormat` | パートの名前と出し方（`"Part {n}"`、`"{name}"`） | TOEIC の Part 1〜7 |
| `spokenParts` | 選択肢が音声だけで、解答中は A/B/C だけ出すパート | リスニングの Part 1・2 |
| `talkParts` | 会話・トーク＋設問読み上げのパート（先読み・トークのみシャドーイング） | リスニングの Part 3・4 |
| `minChoices` | 選択肢がこれより少ないと警告 | Part 2 は 3、ほかは 4 |
| `timeLimit` | リーディング本番モードの制限時間（分） | 75 |

カード自体は toeic-anki スキルで作る。新しい本はページの作りが違うので、スキル側に読み取り処理を足し、Title を上の `titlePattern` に合う形で付ける。

### 2. アプリで読み込む

アプリの「パックを読み込む」から `toeic-pack.zip` を選ぶ。問題・音声・画像はその端末の IndexedDB に保存され、外部には送られない。
新しいパックを読み込み直しても、解答履歴・★・メモは残る。

### 開発

```bash
cd app
npm install
npm run dev          # http://localhost:5173
npm test             # vitest
npm run build        # dist/ に静的ファイル
```

開発中は `dev-pack.zip`（リポジトリ直下、.gitignore 済み）を「開発用: ローカルのパックを読み込む」で読み込める。

## 著作権について

アプリのコードには本の内容を一切含めない。パック（問題文・音声・画像）は利用者が自分の端末で読み込むもので、
リポジトリにもデプロイ先にも置かない（`.gitignore` で `*.zip` などを除外している）。
