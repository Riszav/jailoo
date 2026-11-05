// Стикеры-картинки: общий список для сервера (require) и браузера (обычный <script>).
// id совпадает с именем файла в static/ (без расширения), label — подпись для title/alt.
const STICKERS = [
  { id: "hochetsa", label: "Хочется" },
  { id: "ohayo", label: "Охаё" },
  { id: "nice", label: "Найс" },
  { id: "rizz", label: "Ризз" },
  { id: "iomaio", label: "Ёмаё" },
  { id: "elkipalki", label: "Ёлки-палки" },
  { id: "ne_rugatsa", label: "Не ругаться" },
  { id: "pls", label: "Плиз" },
  { id: "aaaaaa", label: "Ааааа!" },
  { id: "rasstrelat", label: "Расстрелять" },
];

if (typeof module !== "undefined") module.exports = { STICKERS };
