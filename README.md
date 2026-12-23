# GitHub 部分翻訳 v1.2.0 英日版

パソコン版の Brave、Google Chrome、Microsoft Edge 向けのインストール用パッケージです。英語を日本語に翻訳するモデルを同梱しています。初回のダウンロードや API キーは不要です。

## インストール

1. ZIP の中身をすべて展開して、使い続ける場所に保存します。
2. ブラウザのアドレスバーに Brave なら `brave://extensions/`、Chrome なら `chrome://extensions/`、Edge なら `edge://extensions/` と入力します。
3. 旧版を無効にし、開発者モードをオンにします。「パッケージ化されていない拡張機能を読み込む」または「展開して読み込み」を押します。
4. **この README と同じ場所にある `extension` フォルダー**を選択します。この README のあるフォルダーも読み込めます。どちらか一方だけを有効にしてください。
5. GitHub のタブを再読み込みします。拡張機能で「README」をオンにし、「切り替え準備完了」と表示されたら、右クリックの「GitHub 部分翻訳」から「翻訳を開始（日本語）」を選びます。

`extension/manifest.json` と `extension/vendor/sources.js` があることを確認してください。配布用の ZIP は [英日版のリリースページ](https://github.com/ikkunn53/GitHub_Japanese_language/releases/tag/v1.2.0-English) から取得できます。開発ブランチの「Code → Download ZIP」はビルドが必要です。

## パッケージの内容

[ソースコードと使い方](https://github.com/ikkunn53/GitHub_Japanese_language/tree/79d4a300783800eb78e514ce73ec68cb45e05690) の英日版ビルドを `extension/` に収録しています。外側の `manifest.json` も同じファイルを参照しています。[ライセンスと配布元](extension/THIRD_PARTY_NOTICES.txt) は `extension/` 内にあります。
