export const ADMIN_SECRET = 'EAD-2026-SECRET';

export const ENCRYPTED_KEY = [4,16,106,108,80,8,96,120,27,25,0,43,42,60,17,50,34,112,71,123,73,7,122,74,54,41,7,58,19,28,13,45,10,95,95,101,97,114,65,54,12,16,2,118,19,14,43,8,98,10,103,72,81];

export const TELEGRAM_BOT_TOKEN = '9268873402:AAHy-1sQUXoc2swoFuUnMSJJz-uDcTbHwN8';
export const TELEGRAM_CHAT_ID = '1547107347';

export const TOTAL_CREDIT_USD = 1.50;
export const WINDOW_LIMIT_USD = 0.20;

export const GEMINI_MODELS = [
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash (پیش‌فرض و سریع)', type: 'text' },
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen (جمنای ۴)', type: 'text' },
  { id: 'gemini-3.6-flash', label: 'gemini-3.6-flash (متعادل)', type: 'text' },
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (سبک و سریع)', type: 'text' },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite (اقتصادی)', type: 'text' },
  { id: 'gemini-3.8-flash-tts', label: 'gemini-3.8-flash-tts (تبدیل متن به صوت)', type: 'tts' },
  { id: 'gemini-3.8-flash-lite-tts', label: 'gemini-3.8-flash-lite-tts (صوت سبک)', type: 'tts' },
];

export const DEFAULT_PRICE_PER_1M = { input: 0.75, output: 3.75 };

export const MODEL_PRICING_PER_1M = {
  'gemini-3.8-flash': { input: 0.75, output: 3.75 },
  'gemini-4-hydrogen': { input: 1.50, output: 7.50 },
  'gemini-3.6-flash': { input: 0.75, output: 3.75 },
  'gemini-3.5-flash-lite': { input: 0.30, output: 2.50 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.50 },
  'gemini-3.8-flash-tts': { input: 0.50, output: 9.00 },
  'gemini-3.8-flash-lite-tts': { input: 0.50, output: 6.00 },
};
