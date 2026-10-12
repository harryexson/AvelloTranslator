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
].map(([code, name, native]) => ({
  code,
  name,
  native,
  validation: "Awaiting device validation",
  rtl: ["ar", "he"].includes(code),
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
