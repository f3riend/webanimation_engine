import { en } from "./en";
import { tr, type MessageKey } from "./tr";

export type Locale = "tr" | "en";
export type { MessageKey };
export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

const dictionaries: Record<Locale, Record<MessageKey, string>> = { tr, en };

export function createTranslator(locale: Locale = "tr"): Translate {
  const dict = dictionaries[locale];
  return (key, params) => {
    const msg = dict[key];
    return params ? msg.replace(/%\{(\w+)\}/g, (m, name: string) => String(params[name] ?? m)) : msg;
  };
}
