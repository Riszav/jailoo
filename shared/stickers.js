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

// Звуковые стикеры — мемные звуки: файл static/sounds/<id>.mp3, слышат все в комнате (у кого включён звук).
// gain выравнивает громкость клипов между собой (замерено по громкой половине каждого клипа).
const SOUND_STICKERS = [
  { id: "faah", label: "Фааах", icon: "😩", gain: 0.87 },
  { id: "bruh", label: "Bruh", icon: "🗿", gain: 0.49 },
  { id: "boom", label: "Бум", icon: "💥", gain: 0.28 },
  { id: "huh", label: "Huh?", icon: "🐱", gain: 0.22 },
  { id: "wow", label: "Wow", icon: "😮", gain: 2.9 },
  { id: "krysa", label: "Ля ты крыса", icon: "🐀", gain: 0.22 },
  { id: "fiasko", label: "Фиаско, братан", icon: "🤦", gain: 0.71 },
  { id: "damage", label: "Emotional damage", icon: "💔", gain: 0.42 },
  { id: "trombone", label: "Грустный тромбон", icon: "🎺", gain: 0.49 },
  { id: "failed", label: "Mission failed", icon: "🎯", gain: 0.42 },
  { id: "dundun", label: "Дун-дун-дун", icon: "😱", gain: 0.81 },
  { id: "pipe", label: "Труба", icon: "🔩", gain: 0.27 },
  { id: "rizz", label: "Ризз", icon: "😏", gain: 0.64 },
  { id: "suii", label: "Сиуу!", icon: "⚽", gain: 2.4 },
  { id: "airhorn", label: "Дудка", icon: "📯", gain: 0.55 },
];

if (typeof module !== "undefined") module.exports = { STICKERS, SOUND_STICKERS };
