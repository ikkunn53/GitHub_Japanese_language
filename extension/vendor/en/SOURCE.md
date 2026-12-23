# @langle/mt-en-ja

English–Japanese translation model for the Langle app's on-device translator: Mozilla's English to Japanese translation model for Bergamot.

The files are a translation model's weights, shortlist and vocabularies, as Mozilla released them, split into parts that `manifest.json` lists in order. The app downloads them, checks each against the SHA-256 values it ships with, joins the parts and gives them to the Bergamot translator. They contain no code.

## Sources

- [Firefox Translations, English to Japanese model (base-memory)](https://mozilla.github.io/translations/model-registry/), the released files in https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/en-ja/llmaat_finetune10M_qe8_f2_ApiGGQIwTKuF9i_k3n9Q2Q/exported/: the model, its lexical shortlist and its vocabularies. By Mozilla. License: [MPL 2.0](https://www.mozilla.org/en-US/MPL/2.0/).

## License

[Mozilla Public License 2.0 (MPL 2.0)](https://www.mozilla.org/en-US/MPL/2.0/). The files were changed from the sources: none; each file larger than 8 MiB is split into parts, which manifest.json lists in order. See `LICENSE`.
