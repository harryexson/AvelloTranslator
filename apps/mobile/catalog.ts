export const languages = [
  ["en", "English", "English"],
  ["es", "Spanish", "Español"],
  ["fr", "French", "Français"],
  ["it", "Italian", "Italiano"],
  ["de", "German", "Deutsch"],
  ["pt", "Portuguese", "Português"],
  ["nl", "Dutch", "Nederlands"],
  ["zh", "Chinese", "中文"],
  ["ja", "Japanese", "日本語"],
  ["ko", "Korean", "한국어"],
  ["ar", "Arabic", "العربية"],
  ["hi", "Hindi", "हिन्दी"],
  ["vi", "Vietnamese", "Tiếng Việt"],
  ["th", "Thai", "ไทย"],
  ["tr", "Turkish", "Türkçe"],
  ["el", "Greek", "Ελληνικά"],
  ["pl", "Polish", "Polski"],
  ["ru", "Russian", "Русский"],
  ["uk", "Ukrainian", "Українська"],
  ["he", "Hebrew", "עברית"],
  ["id", "Indonesian", "Bahasa Indonesia"],
  ["sv", "Swedish", "Svenska"],
  ["no", "Norwegian", "Norsk"],
  ["da", "Danish", "Dansk"],
  ["fi", "Finnish", "Suomi"],
  ["af", "Afrikaans", "Afrikaans"],
  ["hy", "Armenian", "Հայերեն"],
  ["az", "Azerbaijani", "Azərbaycanca"],
  ["be", "Belarusian", "Беларуская"],
  ["bs", "Bosnian", "Bosanski"],
  ["bg", "Bulgarian", "Български"],
  ["ca", "Catalan", "Català"],
  ["hr", "Croatian", "Hrvatski"],
  ["cs", "Czech", "Čeština"],
  ["et", "Estonian", "Eesti"],
  ["gl", "Galician", "Galego"],
  ["hu", "Hungarian", "Magyar"],
  ["is", "Icelandic", "Íslenska"],
  ["kn", "Kannada", "ಕನ್ನಡ"],
  ["kk", "Kazakh", "Қазақша"],
  ["lv", "Latvian", "Latviešu"],
  ["lt", "Lithuanian", "Lietuvių"],
  ["mk", "Macedonian", "Македонски"],
  ["ms", "Malay", "Bahasa Melayu"],
  ["mr", "Marathi", "मराठी"],
  ["mi", "Māori", "Te Reo Māori"],
  ["ne", "Nepali", "नेपाली"],
  ["fa", "Persian", "فارسی"],
  ["ro", "Romanian", "Română"],
  ["sr", "Serbian", "Српски"],
  ["sk", "Slovak", "Slovenčina"],
  ["sl", "Slovenian", "Slovenščina"],
  ["sw", "Swahili", "Kiswahili"],
  ["tl", "Tagalog", "Tagalog"],
  ["ta", "Tamil", "தமிழ்"],
  ["ur", "Urdu", "اردو"],
  ["cy", "Welsh", "Cymraeg"],
].map(([code, name, native]) => ({
  code,
  name,
  native,
  validation: "Speech support listed; quality varies",
  rtl: ["ar", "he", "fa", "ur"].includes(code),
}));
export const modes = [
  "Everyday",
  "Travel",
  "Restaurant",
  "Hotel",
  "Business",
  "Customer service",
  "Church & ministry",
  "School & family",
  "Workplace",
  "Emergency",
];
export const language = (code: string) =>
  languages.find((l) => l.code === code)!;
export type Turn = {
  id: string;
  original: string;
  translation: string;
  source: string;
  target: string;
  audio: string | null;
  audioError?: string;
  timings?: Record<string, number>;
};
export const colors = {
  ink: "#25233E",
  muted: "#706B85",
  iris: "#6951DF",
  pale: "#EEE9FF",
  apricot: "#FFF0E6",
  peach: "#F3B493",
  paper: "#F6F6FB",
  white: "#FFFFFF",
};
