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
    };
    tileCache?: {
      enabled?: boolean;
      maxMb?: number;
      maxAgeDays?: number;
    };
  };
  trailViewer?: any;
  chrome?: {
    webview?: {
      postMessage(message: string): void;
      addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
    };
  };
}
