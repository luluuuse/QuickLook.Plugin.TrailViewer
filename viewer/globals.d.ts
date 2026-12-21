interface Window {
  L: any;
  __TRAILVIEWER_RUNTIME_CONFIG__?: {
    tiandituKey?: string;
    direct?: boolean;
    customSources?: Array<Record<string, unknown>>;
    recapPeaks?: {
      v?: number;
      customNames?: Record<string, string>;
      peakCache?: Record<string, { zh?: string; en?: string }>;
      personalPeaks?: Array<{ zh: string; lat: number; lon: number }>;
      routeFingerprints?: Array<{ name: string; core?: string; pts: number[]; distKm: number; asc?: number; maxEle?: number | null; loop?: boolean }>;
      cloudSent?: Record<string, string>;
    };
    tileCache?: {
      enabled?: boolean;
      maxMb?: number;
      maxAgeDays?: number;
    };
  };
  __TRAILVIEWER_RECAP_PEAKS__?: {
    v?: number;
    customNames?: Record<string, string>;
    peakCache?: Record<string, { zh?: string; en?: string }>;
    personalPeaks?: Array<{ zh: string; lat: number; lon: number }>;
    routeFingerprints?: Array<{ name: string; core?: string; pts: number[]; distKm: number; asc?: number; maxEle?: number | null; loop?: boolean }>;
    cloudSent?: Record<string, string>;
  } | null;
  trailViewer?: any;
  chrome?: {
    webview?: {
      postMessage(message: string): void;
      addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
    };
  };
}
