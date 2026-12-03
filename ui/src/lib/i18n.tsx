"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";

export type Lang = "zh" | "en";

const STRINGS = {
  zh: {
    appTitle: "九巴路線助手",
    appSubtitle: "實時到站 · 車費查詢 · 九巴／龍運",
    unofficial: "非官方",
    // Sent to the agent so it answers in this language by default.
    agentLanguage: "Traditional Chinese (Hong Kong Cantonese, 繁體中文)",
    welcome: "你好！想知巴士幾時到、車費幾多？問我啦。",
    placeholder: "輸入路線、車站或問題，例如「1A 幾時到旺角？」",
    disclaimer: "資料來自運輸署開放數據，僅供參考。",
    suggestions: [
      { title: "附近巴士", message: "我附近有咩巴士就嚟到？" },
      { title: "1A 幾時到旺角", message: "下一班往尖沙咀碼頭嘅 1A 幾時到旺角？" },
      { title: "960 車費", message: "960 車費幾多？" },
      { title: "旺角奶路臣街", message: "旺角奶路臣街有咩巴士就嚟到？" },
      { title: "1 號車站", message: "1 號往尖沙咀碼頭經過邊啲站？" },
    ],
    kinds: { reasoning: "思考", tool: "工具", message: "訊息" },
    thinking: "思考中…",
    thoughtProcess: "思考過程",
    working: "處理中",
    workedFor: (s: string) => `已處理 ${s}`,
    seconds: (n: number) => `${n} 秒`,
    toolsUsed: (n: number) => `${n} 項工具`,
    failed: (n: number) => `${n} 項失敗`,
    tools: {
      search_route: "查詢路線",
      get_route_stops: "載入車站",
      find_stops: "搜尋車站",
      search_address: "搜尋地點",
    } as Record<string, string>,
    checkingArrivals: (route: string) => `查詢 ${route} 到站時間`,
    arrivalsAt: (route: string, stops: string) => `到站時間 · ${route} @ ${stops}`,
    checkingStop: "查詢車站班次",
    busesAt: (stop: string) => `車站班次 · ${stop}`,
    checkingFare: (route: string) => `查詢 ${route} 車費`,
    fareTitle: "車費及行車時間",
    fareStep: (route: string) => `車費及行車時間 · ${route}`,
    fareNote: "全程成人車費，中途上車或會較便宜（分段收費）。",
    to: (dest: string) => `往 ${dest}`,
    updated: (t: string) => `更新於 ${t}`,
    minutes: (n: number) => `${n} 分鐘`,
    approxMinutes: (n: number) => `約 ${n} 分鐘`,
    arriving: "即將抵達",
    noBus: "暫無班次",
    noData: "沒有資料",
    newChat: "新對話",
    location: {
      locating: "定位中…",
      granted: "已定位",
      denied: "開啟定位",
      unsupported: "不支援定位",
      deniedHint: "未能取得位置。請在瀏覽器設定允許定位，然後再按此重試。",
      grantedHint: (m: number) => `已取得你的位置（準確度約 ${m} 米），可以問「附近有咩巴士」。`,
    },
    checkingNearby: "搜尋附近車站",
    nearbyStops: (n: number) => `附近車站 · ${n} 個`,
    nearbyTitle: "附近車站",
    meters: (m: number) => `${m} 米`,
    map: {
      show: "地圖",
      hide: "收起地圖",
      empty: "問我路線或地點，結果會即時顯示喺地圖上。撳車站可以揀「呢度」。",
      you: "你的位置",
      selected: "已選車站",
      clearSelection: "取消選擇",
      updating: "更新中…",
      showOthers: (n: number) => `＋ 顯示其他 ${n} 條查過嘅路線`,
      hideOthers: "－ 隱藏其他路線",
      busesHere: "呢個站有咩巴士就嚟到？",
      busesHereMessage: (stop: string) => `「${stop}」有咩巴士就嚟到？`,
      routeHere: (route: string) => `${route} 幾時到呢個站？`,
      routeHereMessage: (route: string, dest: string, stop: string) => `往${dest}嘅 ${route} 幾時到「${stop}」？`,
    },
    model: {
      label: "模型",
      loading: "載入模型中…",
      input: "輸入",
      output: "輸出",
      perMillion: "每百萬 tokens（美元）",
      offpeak: "非繁忙時段半價",
      offpeakHint: "平日 UTC 12:00–18:00 以外及週末",
      note: "按用量收費，貴嘅模型通常更聰明。價格來源：ollama.com/pricing",
      current: "目前使用",
    },
  },
  en: {
    appTitle: "KMB Route Assistant",
    appSubtitle: "Live arrivals · Fares · KMB / Long Win",
    unofficial: "Unofficial",
    agentLanguage: "English",
    welcome: "Hi! Ask me when your bus is coming or how much it costs.",
    placeholder: "Ask about a route or stop, e.g. “When is the next 1A at Mong Kok?”",
    disclaimer: "Data from Transport Department open data. For reference only.",
    suggestions: [
      { title: "Buses near me", message: "Which buses are arriving soon near me?" },
      { title: "1A at Mong Kok", message: "When is the next 1A to Star Ferry arriving at Mong Kok?" },
      { title: "960 fare", message: "How much is route 960?" },
      { title: "Nelson Street", message: "Which buses are arriving soon at Nelson Street, Mong Kok?" },
      { title: "Route 1 stops", message: "What stops does route 1 to Star Ferry make?" },
    ],
    kinds: { reasoning: "Reasoning", tool: "Tool call", message: "Message" },
    thinking: "Thinking…",
    thoughtProcess: "Thought process",
    working: "Working",
    workedFor: (s: string) => `Worked for ${s}`,
    seconds: (n: number) => `${n}s`,
    toolsUsed: (n: number) => `${n} tool${n === 1 ? "" : "s"}`,
    failed: (n: number) => `${n} failed`,
    tools: {
      search_route: "Looking up route",
      get_route_stops: "Loading stops",
      find_stops: "Searching stops",
      search_address: "Searching places",
    } as Record<string, string>,
    checkingArrivals: (route: string) => `Checking ${route} arrivals`,
    arrivalsAt: (route: string, stops: string) => `Arrivals · ${route} at ${stops}`,
    checkingStop: "Checking buses at stop",
    busesAt: (stop: string) => `Buses at ${stop}`,
    checkingFare: (route: string) => `Looking up ${route} fare`,
    fareTitle: "Fare & journey time",
    fareStep: (route: string) => `Fare & journey time · ${route}`,
    fareNote: "Full-journey adult fare. Boarding mid-route may cost less (section fares).",
    to: (dest: string) => `To ${dest}`,
    updated: (t: string) => `updated ${t}`,
    minutes: (n: number) => `${n} min`,
    approxMinutes: (n: number) => `~${n} min`,
    arriving: "Arriving",
    noBus: "No scheduled bus",
    noData: "No data",
    newChat: "New chat",
    location: {
      locating: "Locating…",
      granted: "Located",
      denied: "Enable location",
      unsupported: "No location",
      deniedHint: "Couldn't get your location. Allow location access in your browser settings, then click to retry.",
      grantedHint: (m: number) => `Using your location (±${m} m). Try “Which buses are near me?”`,
    },
    checkingNearby: "Finding nearby stops",
    nearbyStops: (n: number) => `Nearby stops · ${n}`,
    nearbyTitle: "Nearby stops",
    meters: (m: number) => `${m} m`,
    map: {
      show: "Map",
      hide: "Hide map",
      empty: "Ask about a route or place and it shows up here. Click a stop to make it “here”.",
      you: "You are here",
      selected: "Selected stop",
      clearSelection: "Clear selection",
      updating: "Updating…",
      showOthers: (n: number) => `+ Show ${n} other route${n === 1 ? "" : "s"} looked up`,
      hideOthers: "− Hide other routes",
      busesHere: "Which buses are coming here?",
      busesHereMessage: (stop: string) => `Which buses are arriving soon at ${stop}?`,
      routeHere: (route: string) => `When is the next ${route} here?`,
      routeHereMessage: (route: string, dest: string, stop: string) => `When is the next ${route} to ${dest} arriving at ${stop}?`,
    },
    model: {
      label: "Model",
      loading: "Loading models…",
      input: "In",
      output: "Out",
      perMillion: "per 1M tokens (US$)",
      offpeak: "Half price off-peak",
      offpeakHint: "outside 12:00–18:00 UTC on weekdays, and all weekend",
      note: "Billed by usage; pricier models are usually smarter. Prices: ollama.com/pricing",
      current: "In use",
    },
  },
} satisfies Record<Lang, unknown>;

export type Strings = (typeof STRINGS)["zh"];

/** Labels for CopilotKit's built-in chat UI. */
export const CHAT_LABELS: Record<Lang, Record<string, string>> = {
  zh: {
    chatInputToolbarSendButtonLabel: "發送",
    chatInputToolbarStopButtonLabel: "停止",
    chatInputToolbarAddButtonLabel: "附加檔案",
    assistantMessageToolbarCopyMessageLabel: "複製",
    assistantMessageToolbarCopyCodeLabel: "複製",
    assistantMessageToolbarCopyCodeCopiedLabel: "已複製",
    assistantMessageToolbarThumbsUpLabel: "有幫助",
    assistantMessageToolbarThumbsDownLabel: "沒有幫助",
    assistantMessageToolbarRegenerateLabel: "重新產生",
    assistantMessageToolbarReadAloudLabel: "朗讀",
    userMessageToolbarCopyMessageLabel: "複製",
    userMessageToolbarEditMessageLabel: "編輯",
    chatScrollToBottomLabel: "捲到最底",
    chatConnectingLabel: "連接中…",
    reasoningMessageThinkingLabel: "思考中…",
  },
  en: {},
};

const STORAGE_KEY = "kmb-assistant-lang";

type I18n = { lang: Lang; t: Strings; setLang: (lang: Lang) => void };

const I18nContext = createContext<I18n>({ lang: "zh", t: STRINGS.zh, setLang: () => {} });

// The chosen language lives in localStorage (per browser); Traditional Chinese by default.
const langListeners = new Set<() => void>();
let memoryLang: Lang = "zh"; // fallback when storage is unavailable

function readLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "zh" || saved === "en") return saved;
  } catch {}
  return memoryLang;
}

function subscribeLang(fn: () => void) {
  langListeners.add(fn);
  return () => langListeners.delete(fn);
}

function setLang(next: Lang) {
  memoryLang = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {}
  langListeners.forEach((fn) => fn());
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(subscribeLang, readLang, () => "zh" as const);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-HK" : "en";
  }, [lang]);

  return <I18nContext.Provider value={{ lang, t: STRINGS[lang], setLang }}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);

/** Pick the name in the UI language, with the other language as secondary text. */
export function bilingual(lang: Lang, tc: string, en: string): [primary: string, secondary: string] {
  return lang === "zh" ? [tc, en] : [en, tc];
}
