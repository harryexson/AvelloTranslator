/** Provider-neutral contracts. Adapters must reject uncertain output, never invent it. */
export interface SpeechRecognitionProvider {
  transcribe(
    input: { audio: Buffer; mime: string; source: string },
    signal?: AbortSignal,
  ): Promise<{ text: string; seconds: number | null }>;
}
export interface LanguageDetectionProvider {
  detect(
    input: { text: string; pair: string[] },
    signal?: AbortSignal,
  ): Promise<string | null>;
}
export interface TranslationProvider {
  translate(
    input: {
      text: string;
      pair: string[];
      source: string;
      mode: string;
      context: { original: string; translation: string }[];
    },
    signal?: AbortSignal,
  ): Promise<{
    source: string;
    target: string;
    translation: string;
    needsClarification: boolean;
    tokens: number;
  }>;
}
export interface TextToSpeechProvider {
  speak(text: string, signal?: AbortSignal): Promise<Buffer>;
}
