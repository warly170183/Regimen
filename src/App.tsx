import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildDedupeKey,
  DEFAULT_ALERT_PREFS,
  formatAlertSummary,
  loadAlerts,
  playAlertBeep,
  saveAlerts,
  sendBrowserNotification,
  type AlertPreferences,
} from './alerts/alerts';
import { installWindowRegimenAPI, regimenRegistry } from './api';
import {
  DEFAULT_JUMP_LAMBDA,
  ENGINE_VERSION,
  FRESHNESS_THRESHOLDS,
  TIMEFRAMES,
} from './config';
import { analyzeCandles } from './engine/analyze';
import { generateDemoCandles } from './engine/demo';
import {
  appendLiveLogToFile,
  clearLiveLogFile,
  loadLiveLog,
  loadLiveLogFromFile,
  tamperLiveLogFile,
  trackLiveClose,
  type LogReadResult,
} from './engine/log';
import { freshness } from './filters/freshness';
import {
  fetch500Candles,
  getServerNowMs,
  NetworkFailureError,
  OkxApiError,
  syncServerTime,
} from './okx/rest';
import { OkxLiveStream } from './okx/socket';
import {
  createEmptyBucket,
  mergeCandlesIntoBucket,
  type TimeframeCandleBucket,
} from './okx/store';
import {
  clearMarketCollectionFile,
  loadMarketCollection,
  loadMarketCollectionFromFile,
  recordMarketScanToFile,
  type MarketCollectionState,
} from './radar/collector';
import { loadRadarUniverse, runRadarScan } from './radar/scanner';
import type {
  AlertItem,
  AnalysisSummary,
  AutoScanInterval,
  Candle,
  ConnectionMode,
  FreshnessStatus,
  RadarItem,
  RegimenSnapshot,
  TabId,
  Timeframe,
} from './types';
import { Alerts } from './ui/Alerts';
import { Chart } from './ui/Chart';
import { Criteria } from './ui/Criteria';
import { Header } from './ui/Header';
import { Log } from './ui/Log';
import { Radar } from './ui/Radar';
import { TfCards } from './ui/TfCards';
import { Validation } from './ui/Validation';
import { Verdict } from './ui/Verdict';

const LazyArchitecture = lazy(() =>
  import('./ui/Architecture').then((m) => ({ default: m.Architecture }))
);
const LazyManual = lazy(() =>
  import('./ui/Manual').then((m) => ({ default: m.Manual }))
);

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'estado', label: 'Estado' },
  { id: 'validacion', label: 'Validación' },
  { id: 'registro', label: 'Registro' },
  { id: 'radar', label: 'Radar' },
  { id: 'alertas', label: 'Alertas' },
  { id: 'arquitectura', label: 'Arquitectura' },
  { id: 'manual', label: 'Manual' },
];

function createEmptyBuckets(): Record<Timeframe, TimeframeCandleBucket> {
  return {
    '15m': createEmptyBucket(),
    '1H': createEmptyBucket(),
    '4H': createEmptyBucket(),
    '1Dutc': createEmptyBucket(),
  };
}

function createEmptyAnalyses(): Record<Timeframe, AnalysisSummary | null> {
  return {
    '15m': null,
    '1H': null,
    '4H': null,
    '1Dutc': null,
  };
}

function createEmptyFreshness(): Record<Timeframe, FreshnessStatus> {
  return {
    '15m': freshness('15m', null, null, Date.now()),
    '1H': freshness('1H', null, null, Date.now()),
    '4H': freshness('4H', null, null, Date.now()),
    '1Dutc': freshness('1Dutc', null, null, Date.now()),
  };
}

function createLoadingMap(val: boolean): Record<Timeframe, boolean> {
  return {
    '15m': val,
    '1H': val,
    '4H': val,
    '1Dutc': val,
  };
}

export default function App() {
  const [instId, setInstId] = useState<string>('BTC-USDT-SWAP');
  const [activeTf, setActiveTf] = useState<Timeframe>('1H');
  const [activeTab, setActiveTab] = useState<TabId>('estado');

  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('rest');
  const [isDemo, setIsDemo] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [jumpLambda, setJumpLambda] = useState<number>(DEFAULT_JUMP_LAMBDA);
  const [showJumpBand, setShowJumpBand] = useState<boolean>(false);

  const [buckets, setBuckets] = useState<Record<Timeframe, TimeframeCandleBucket>>(
    createEmptyBuckets
  );
  const [analyses, setAnalyses] = useState<Record<Timeframe, AnalysisSummary | null>>(
    createEmptyAnalyses
  );
  const [loadingTfs, setLoadingTfs] = useState<Record<Timeframe, boolean>>(() =>
    createLoadingMap(true)
  );
  const [freshnessMap, setFreshnessMap] = useState<Record<Timeframe, FreshnessStatus>>(
    createEmptyFreshness
  );

  const [logState, setLogState] = useState<LogReadResult>(() => loadLiveLog());
  const [alerts, setAlerts] = useState<AlertItem[]>(() => loadAlerts());
  const [alertPrefs, setAlertPrefs] = useState<AlertPreferences>(DEFAULT_ALERT_PREFS);
  const [toastAlert, setToastAlert] = useState<AlertItem | null>(null);

  // Radar & Automatic Market Collection state (lives in App so it keeps running across tabs)
  const [radarScanTf, setRadarScanTf] = useState<Timeframe>('1H');
  const [radarLimit, setRadarLimit] = useState<20 | 40 | 60>(20);
  const [radarIncludeNonCrypto, setRadarIncludeNonCrypto] = useState<boolean>(false);
  const [autoScanMinutes, setAutoScanMinutes] = useState<AutoScanInterval>(0);
  const [collectEnabled, setCollectEnabled] = useState<boolean>(true);
  const [radarScanning, setRadarScanning] = useState<boolean>(false);
  const [radarProgress, setRadarProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [radarItems, setRadarItems] = useState<RadarItem[]>([]);
  const [radarLastScanAt, setRadarLastScanAt] = useState<number | null>(null);
  const [radarNextScanAt, setRadarNextScanAt] = useState<number | null>(null);
  const [radarUsedDemo, setRadarUsedDemo] = useState<boolean>(false);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [marketCollection, setMarketCollection] = useState<MarketCollectionState>(() =>
    loadMarketCollection()
  );

  // Mutable refs for real-time callbacks without stale closures
  const generationRef = useRef(0);
  const instIdRef = useRef(instId);
  const isDemoRef = useRef(isDemo);
  const jumpLambdaRef = useRef(jumpLambda);
  const bucketsRef = useRef(buckets);
  const analysesRef = useRef(analyses);
  const alertsRef = useRef(alerts);
  const alertPrefsRef = useRef(alertPrefs);
  const streamRef = useRef<OkxLiveStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reloadingGapRef = useRef<Set<Timeframe>>(new Set());

  const radarAbortRef = useRef<AbortController | null>(null);
  const radarScanningRef = useRef(radarScanning);
  const autoScanMinutesRef = useRef(autoScanMinutes);
  const collectEnabledRef = useRef(collectEnabled);
  const radarNextScanAtRef = useRef(radarNextScanAt);
  const marketCollectionRef = useRef(marketCollection);
  const radarConfigRef = useRef({
    scanTf: radarScanTf,
    limit: radarLimit,
    includeNonCrypto: radarIncludeNonCrypto,
  });

  instIdRef.current = instId;
  isDemoRef.current = isDemo;
  jumpLambdaRef.current = jumpLambda;
  bucketsRef.current = buckets;
  analysesRef.current = analyses;
  alertsRef.current = alerts;
  alertPrefsRef.current = alertPrefs;
  radarScanningRef.current = radarScanning;
  autoScanMinutesRef.current = autoScanMinutes;
  collectEnabledRef.current = collectEnabled;
  radarNextScanAtRef.current = radarNextScanAt;
  marketCollectionRef.current = marketCollection;
  radarConfigRef.current = {
    scanTf: radarScanTf,
    limit: radarLimit,
    includeNonCrypto: radarIncludeNonCrypto,
  };

  const handleTamperLogTest = useCallback(() => {
    void tamperLiveLogFile().then(setLogState);
  }, []);

  const handleClearLog = useCallback(() => {
    void clearLiveLogFile().then(setLogState);
  }, []);

  const pushAlert = useCallback((item: AlertItem) => {
    const existing = alertsRef.current;
    if (existing.some((a) => a.dedupeKey === item.dedupeKey)) return;

    const prefs = alertPrefsRef.current;
    if (!prefs.enabledTypes[item.type] || !prefs.enabledTfs[item.tf]) return;

    const next = [item, ...existing].slice(0, 300);
    alertsRef.current = next;
    setAlerts(next);
    saveAlerts(next);
    regimenRegistry.emit('alert', item);

    if (prefs.inAppBanner) {
      setToastAlert(item);
      window.setTimeout(() => {
        setToastAlert((cur) => (cur?.id === item.id ? null : cur));
      }, 6000);
    }
    if (prefs.sound) {
      playAlertBeep();
    }
    if (prefs.browserNotification) {
      sendBrowserNotification(item.title, item.detail);
    }
  }, []);

  const processClosedAnalysis = useCallback(
    (
      targetInst: string,
      tf: Timeframe,
      closedCandles: Candle[],
      prevAnalysis: AnalysisSummary | null,
      isLiveCloseEvent: boolean
    ) => {
      const summary = analyzeCandles(closedCandles, {
        tf,
        jumpLambda: jumpLambdaRef.current,
        includeHmm: true,
      });

      setAnalyses((prev) => ({ ...prev, [tf]: summary }));

      if (isLiveCloseEvent && !isDemoRef.current && summary.sufficient && summary.latest) {
        const nowServer = getServerNowMs();
        const { added, readResult } = trackLiveClose({
          instId: targetInst,
          tf,
          closedCandles,
          analysis: summary,
          serverNowMs: nowServer,
          isDemo: false,
          jumpLambda: jumpLambdaRef.current,
        });
        setLogState((prev) => ({
          ...readResult,
          filePath: prev.filePath ?? 'data/regimen-registro.jsonl',
        }));
        if (added.length > 0) {
          regimenRegistry.emit('close', added[0]);
          void appendLiveLogToFile(added).then((res) => {
            if (res.ok && res.filePath) {
              setLogState((prev) => ({ ...prev, filePath: res.filePath }));
            } else if (!res.ok && res.error) {
              setLogState((prev) => ({ ...prev, storageError: res.error ?? null }));
            }
          });
        }

        const latest = summary.latest;
        const prevLatest = prevAnalysis?.latest ?? null;
        if (prevLatest && latest.ts > prevLatest.ts) {
          // 1. Regime state change alert
          if (latest.state !== prevLatest.state) {
            const { title, detail } = formatAlertSummary('cambio', targetInst, tf, {
              state: latest.state,
              prevState: prevLatest.state,
            });
            pushAlert({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              dedupeKey: buildDedupeKey('cambio', targetInst, tf, latest.ts),
              type: 'cambio',
              instId: targetInst,
              tf,
              candleTs: latest.ts,
              createdAt: nowServer,
              title,
              detail,
              state: latest.state,
              prevState: prevLatest.state,
            });
          }

          // 2. New ADX exhaustion alert
          if (summary.exhaustionActive && !prevAnalysis?.exhaustionActive) {
            const { title, detail } = formatAlertSummary('agotamiento', targetInst, tf);
            pushAlert({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              dedupeKey: buildDedupeKey('agotamiento', targetInst, tf, latest.ts),
              type: 'agotamiento',
              instId: targetInst,
              tf,
              candleTs: latest.ts,
              createdAt: nowServer,
              title,
              detail,
            });
          }
        }
      }
    },
    [pushAlert]
  );

  const reloadTimeframeHistory = useCallback(
    async (targetInst: string, tf: Timeframe, gen: number) => {
      if (reloadingGapRef.current.has(tf)) return;
      reloadingGapRef.current.add(tf);
      try {
        const candles = await fetch500Candles(targetInst, tf, abortRef.current?.signal);
        if (gen !== generationRef.current || targetInst !== instIdRef.current) return;
        const nowServer = getServerNowMs();
        const merged = mergeCandlesIntoBucket(createEmptyBucket(), candles, tf, nowServer);
        setBuckets((prev) => ({ ...prev, [tf]: merged.bucket }));
        processClosedAnalysis(
          targetInst,
          tf,
          merged.bucket.closedCandles,
          analysesRef.current[tf],
          false
        );
      } catch {
        // Ignore transient gap reload error; next poll/reconnect will retry
      } finally {
        reloadingGapRef.current.delete(tf);
      }
    },
    [processClosedAnalysis]
  );

  const loadInstrument = useCallback(
    async (nextInstId: string, nextTf?: Timeframe) => {
      const normalized = nextInstId.trim().toUpperCase();
      if (!normalized) return;

      // Clean teardown of previous instrument stream, timers & requests
      generationRef.current += 1;
      const gen = generationRef.current;
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      streamRef.current?.destroy();
      streamRef.current = null;
      reloadingGapRef.current.clear();

      setInstId(normalized);
      if (nextTf) setActiveTf(nextTf);
      setErrorMessage(null);
      setIsDemo(false);
      setConnectionMode('rest');
      setBuckets(createEmptyBuckets());
      setAnalyses(createEmptyAnalyses());
      setLoadingTfs(createLoadingMap(true));
      setFreshnessMap(createEmptyFreshness());

      try {
        await syncServerTime(ac.signal);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof OkxApiError) {
          setErrorMessage(err.message);
          setConnectionMode('error');
          setLoadingTfs(createLoadingMap(false));
          return;
        }
        // Network failure on initial server time -> demo fallback
        if (err instanceof NetworkFailureError) {
          if (gen !== generationRef.current) return;
          setIsDemo(true);
          setConnectionMode('demo');
          const now = Date.now();
          const nextBuckets = createEmptyBuckets();
          for (const tfCfg of TIMEFRAMES) {
            const demoCandles = generateDemoCandles(normalized, tfCfg.id, 500, now);
            const merged = mergeCandlesIntoBucket(
              createEmptyBucket(),
              demoCandles,
              tfCfg.id,
              now
            );
            nextBuckets[tfCfg.id] = merged.bucket;
            processClosedAnalysis(
              normalized,
              tfCfg.id,
              merged.bucket.closedCandles,
              null,
              false
            );
          }
          setBuckets(nextBuckets);
          setLoadingTfs(createLoadingMap(false));
          return;
        }
      }

      // Load 500 candles sequentially via single 110ms queue for all 4 timeframes
      let initialApiError: OkxApiError | null = null;
      let initialNetFailure = false;

      for (const tfCfg of TIMEFRAMES) {
        if (gen !== generationRef.current || ac.signal.aborted) return;
        try {
          const candles = await fetch500Candles(normalized, tfCfg.id, ac.signal);
          if (gen !== generationRef.current || ac.signal.aborted) return;

          const nowServer = getServerNowMs();
          const merged = mergeCandlesIntoBucket(
            createEmptyBucket(),
            candles,
            tfCfg.id,
            nowServer
          );
          setBuckets((prev) => ({ ...prev, [tfCfg.id]: merged.bucket }));
          processClosedAnalysis(
            normalized,
            tfCfg.id,
            merged.bucket.closedCandles,
            null,
            false
          );
          setLoadingTfs((prev) => ({ ...prev, [tfCfg.id]: false }));
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setLoadingTfs((prev) => ({ ...prev, [tfCfg.id]: false }));
          if (err instanceof OkxApiError) {
            initialApiError = err;
            break;
          }
          if (err instanceof NetworkFailureError) {
            initialNetFailure = true;
            break;
          }
        }
      }

      if (gen !== generationRef.current || ac.signal.aborted) return;

      if (initialApiError) {
        setErrorMessage(initialApiError.message);
        setConnectionMode('error');
        return;
      }

      if (initialNetFailure) {
        setIsDemo(true);
        setConnectionMode('demo');
        const now = Date.now();
        const nextBuckets = createEmptyBuckets();
        for (const tfCfg of TIMEFRAMES) {
          const demoCandles = generateDemoCandles(normalized, tfCfg.id, 500, now);
          const merged = mergeCandlesIntoBucket(
            createEmptyBucket(),
            demoCandles,
            tfCfg.id,
            now
          );
          nextBuckets[tfCfg.id] = merged.bucket;
          processClosedAnalysis(
            normalized,
            tfCfg.id,
            merged.bucket.closedCandles,
            null,
            false
          );
        }
        setBuckets(nextBuckets);
        setLoadingTfs(createLoadingMap(false));
        return;
      }

      // Start WebSocket real-time stream (with fallback URL, ping, reconnect, and REST backup)
      const stream = new OkxLiveStream(normalized, {
        onStatusChange: (mode) => {
          if (gen !== generationRef.current) return;
          setConnectionMode(mode);
        },
        onCandles: (tf, incoming) => {
          if (gen !== generationRef.current) return;
          const nowServer = getServerNowMs();
          const currentBucket = bucketsRef.current[tf];
          const prevAnalysis = analysesRef.current[tf];
          const res = mergeCandlesIntoBucket(currentBucket, incoming, tf, nowServer);

          setBuckets((prev) => ({ ...prev, [tf]: res.bucket }));

          if (res.gapDetected) {
            void reloadTimeframeHistory(normalized, tf, gen);
          } else if (res.newClosed.length > 0) {
            processClosedAnalysis(
              normalized,
              tf,
              res.bucket.closedCandles,
              prevAnalysis,
              true
            );
          }
        },
        onReconnectReload: () => {
          if (gen !== generationRef.current) return;
          void syncServerTime(ac.signal).catch(() => undefined);
          for (const tfCfg of TIMEFRAMES) {
            void reloadTimeframeHistory(normalized, tfCfg.id, gen);
          }
        },
      });

      streamRef.current = stream;
      stream.start();
    },
    [processClosedAnalysis, reloadTimeframeHistory]
  );

  // Initial load & Titán RegimenAPI installation + load local files from disk
  useEffect(() => {
    installWindowRegimenAPI();
    void loadInstrument('BTC-USDT-SWAP');
    void loadLiveLogFromFile().then(setLogState);
    void loadMarketCollectionFromFile().then(setMarketCollection);

    return () => {
      generationRef.current += 1;
      abortRef.current?.abort();
      streamRef.current?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recompute jump & analysis when jumpLambda changes
  useEffect(() => {
    for (const tfCfg of TIMEFRAMES) {
      const bucket = bucketsRef.current[tfCfg.id];
      if (bucket.closedCandles.length > 0) {
        processClosedAnalysis(
          instIdRef.current,
          tfCfg.id,
          bucket.closedCandles,
          analysesRef.current[tfCfg.id],
          false
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpLambda]);

  // Bind RegimenAPI snapshot & emit updates
  useEffect(() => {
    const getSnapshot = (): RegimenSnapshot => ({
      version: ENGINE_VERSION,
      instId,
      activeTf,
      connectionMode,
      isDemo,
      errorMessage,
      jumpLambda,
      timeframes: {
        '15m': {
          closedCount: buckets['15m'].closedCandles.length,
          formingCandle: buckets['15m'].formingCandle,
          analysis: analyses['15m'],
          freshness: freshnessMap['15m'],
        },
        '1H': {
          closedCount: buckets['1H'].closedCandles.length,
          formingCandle: buckets['1H'].formingCandle,
          analysis: analyses['1H'],
          freshness: freshnessMap['1H'],
        },
        '4H': {
          closedCount: buckets['4H'].closedCandles.length,
          formingCandle: buckets['4H'].formingCandle,
          analysis: analyses['4H'],
          freshness: freshnessMap['4H'],
        },
        '1Dutc': {
          closedCount: buckets['1Dutc'].closedCandles.length,
          formingCandle: buckets['1Dutc'].formingCandle,
          analysis: analyses['1Dutc'],
          freshness: freshnessMap['1Dutc'],
        },
      },
    });

    regimenRegistry.bind(getSnapshot, (id, tf) => {
      void loadInstrument(id, tf);
    });
    regimenRegistry.emit('snapshot', getSnapshot());
  }, [
    instId,
    activeTf,
    connectionMode,
    isDemo,
    errorMessage,
    jumpLambda,
    buckets,
    analyses,
    freshnessMap,
    loadInstrument,
  ]);

  // Freshness check every 5s against OKX server time
  useEffect(() => {
    const check = () => {
      if (isDemoRef.current) return;
      const nowServer = getServerNowMs();
      const nextMap = createEmptyFreshness();

      for (const tfCfg of TIMEFRAMES) {
        const b = bucketsRef.current[tfCfg.id];
        const st = freshness(tfCfg.id, b.lastClosedTs, b.lastReceivedAt, nowServer);
        nextMap[tfCfg.id] = st;

        if ((st.delayed || st.silent) && b.lastClosedTs !== null) {
          const expectedClosedOpen =
            Math.floor(nowServer / tfCfg.durationMs) * tfCfg.durationMs - tfCfg.durationMs;
          const { title, detail } = formatAlertSummary(
            'atrasado',
            instIdRef.current,
            tfCfg.id,
            {
              detail: st.silent
                ? `Sin datos desde hace ${st.silentSeconds} s.`
                : `Falta cierre tras ${st.delaySeconds} s.`,
            }
          );
          pushAlert({
            id: `${Date.now()}-${tfCfg.id}`,
            dedupeKey: buildDedupeKey('atrasado', instIdRef.current, tfCfg.id, expectedClosedOpen),
            type: 'atrasado',
            instId: instIdRef.current,
            tf: tfCfg.id,
            candleTs: expectedClosedOpen,
            createdAt: nowServer,
            title,
            detail,
          });
        }
      }
      setFreshnessMap(nextMap);
    };

    const timer = window.setInterval(check, FRESHNESS_THRESHOLDS.CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [pushAlert]);

  const startRadarScan = useCallback(async () => {
    radarAbortRef.current?.abort();
    const ac = new AbortController();
    radarAbortRef.current = ac;

    const { scanTf, limit, includeNonCrypto } = radarConfigRef.current;
    setRadarScanning(true);
    radarScanningRef.current = true;
    setRadarError(null);
    setRadarItems([]);
    setRadarProgress({ done: 0, total: limit });

    const collectedItems: RadarItem[] = [];
    let usedDemoFlag = isDemoRef.current;

    try {
      const { universe, usedDemo } = await loadRadarUniverse(
        includeNonCrypto,
        isDemoRef.current,
        ac.signal
      );
      if (ac.signal.aborted) return;

      usedDemoFlag = usedDemo;
      setRadarUsedDemo(usedDemo);

      const total = Math.min(limit, universe.length);
      setRadarProgress({ done: 0, total });

      await runRadarScan({
        universe,
        limit,
        tf: scanTf,
        jumpLambda: jumpLambdaRef.current,
        usedDemo,
        signal: ac.signal,
        onItem: (item, completed, totalCount) => {
          collectedItems.push(item);
          setRadarItems((prev) => [...prev, item]);
          setRadarProgress({ done: completed, total: totalCount });
        },
      });

      if (!ac.signal.aborted) {
        const finishedAt = Date.now();
        setRadarLastScanAt(finishedAt);
        if (collectEnabledRef.current && collectedItems.length > 0) {
          const updated = await recordMarketScanToFile(
            {
              items: collectedItems,
              tf: scanTf,
              isDemo: usedDemoFlag,
              scannedAt: finishedAt,
            },
            marketCollectionRef.current
          );
          setMarketCollection(updated);
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setRadarError(err instanceof Error ? err.message : 'Error al escanear Radar');
    } finally {
      if (!ac.signal.aborted) {
        setRadarScanning(false);
        radarScanningRef.current = false;
        const mins = autoScanMinutesRef.current;
        if (mins > 0) {
          const nextAt = Date.now() + mins * 60_000;
          setRadarNextScanAt(nextAt);
          radarNextScanAtRef.current = nextAt;
        } else {
          setRadarNextScanAt(null);
          radarNextScanAtRef.current = null;
        }
      }
    }
  }, []);

  const stopRadarScan = useCallback(() => {
    radarAbortRef.current?.abort();
    setRadarScanning(false);
    radarScanningRef.current = false;
    setAutoScanMinutes(0);
    autoScanMinutesRef.current = 0;
    setRadarNextScanAt(null);
    radarNextScanAtRef.current = null;
  }, []);

  const handleChangeAutoScanMinutes = useCallback(
    (mins: AutoScanInterval) => {
      setAutoScanMinutes(mins);
      autoScanMinutesRef.current = mins;
      if (mins === 0) {
        setRadarNextScanAt(null);
        radarNextScanAtRef.current = null;
      } else if (!radarScanningRef.current) {
        void startRadarScan();
      } else {
        const nextAt = Date.now() + mins * 60_000;
        setRadarNextScanAt(nextAt);
        radarNextScanAtRef.current = nextAt;
      }
    },
    [startRadarScan]
  );

  // Background scheduler for 1 min / 5 min automatic market scanning
  useEffect(() => {
    const id = window.setInterval(() => {
      const mins = autoScanMinutesRef.current;
      if (
        mins > 0 &&
        !radarScanningRef.current &&
        radarNextScanAtRef.current !== null &&
        Date.now() >= radarNextScanAtRef.current
      ) {
        void startRadarScan();
      }
    }, 1000);
    return () => {
      window.clearInterval(id);
      radarAbortRef.current?.abort();
    };
  }, [startRadarScan]);

  const currentAnalysisByKey = useMemo(() => {
    const map = new Map<string, AnalysisSummary>();
    for (const tfCfg of TIMEFRAMES) {
      const a = analyses[tfCfg.id];
      if (a) map.set(`${instId}|${tfCfg.id}`, a);
    }
    return map;
  }, [instId, analyses]);

  const activeBucket = buckets[activeTf];
  const activeAnalysis = analyses[activeTf];
  const activeFreshness = freshnessMap[activeTf];

  return (
    <div className="min-h-screen bg-[#0b0f14] text-[#e6edf5] overflow-x-hidden pb-10">
      <Header
        instId={instId}
        connectionMode={connectionMode}
        errorMessage={errorMessage}
        onSelectInstrument={(id) => void loadInstrument(id)}
      />

      <TfCards
        activeTf={activeTf}
        onSelectTf={setActiveTf}
        analyses={analyses}
        freshnessMap={freshnessMap}
        loadingTfs={loadingTfs}
      />

      {/* 7 Navigation Tabs */}
      <nav
        aria-label="Secciones principales"
        className="mx-auto max-w-6xl px-4 pt-3"
      >
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-white/[0.08]">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2fbf8f] ${
                  active
                    ? 'border-[#2fbf8f] text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
                {tab.id === 'radar' && autoScanMinutes > 0 && (
                  <span className="ml-1.5 font-mono text-[10px] text-[#2fbf8f]">
                    · {autoScanMinutes}m
                  </span>
                )}
                {tab.id === 'alertas' && alerts.length > 0 && (
                  <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                    ({alerts.length})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Optional in-app toast alert */}
      {toastAlert && (
        <div className="mx-auto max-w-6xl px-4 pt-3">
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-lg border border-[#2fbf8f]/40 bg-[#14231d] px-3.5 py-2.5 text-xs text-slate-100"
          >
            <div>
              <span className="font-semibold">{toastAlert.title}</span>
              <span className="ml-2 text-slate-300">{toastAlert.detail}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastAlert(null)}
              className="text-slate-400 hover:text-white cursor-pointer shrink-0"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pt-4 space-y-4">
        {activeTab === 'estado' && (
          <>
            <Verdict
              instId={instId}
              tf={activeTf}
              analysis={activeAnalysis}
              freshness={activeFreshness}
              loading={loadingTfs[activeTf]}
              isDemo={isDemo}
              jumpLambda={jumpLambda}
              onChangeJumpLambda={setJumpLambda}
              showJumpBand={showJumpBand}
              onToggleJumpBand={() => setShowJumpBand((v) => !v)}
            />

            <Chart
              closedCandles={activeBucket.closedCandles}
              formingCandle={activeBucket.formingCandle}
              analysis={activeAnalysis}
              showJumpBand={showJumpBand}
            />

            <Criteria analysis={activeAnalysis} />
          </>
        )}

        {activeTab === 'validacion' && (
          <Validation
            instId={instId}
            tf={activeTf}
            isDemo={isDemo}
            jumpLambda={jumpLambda}
          />
        )}

        {activeTab === 'registro' && (
          <Log
            logState={logState}
            onTamperTest={handleTamperLogTest}
            onClearLog={handleClearLog}
            currentAnalysisByKey={currentAnalysisByKey}
            isDemo={isDemo}
          />
        )}

        {activeTab === 'radar' && (
          <Radar
            scanTf={radarScanTf}
            onChangeScanTf={setRadarScanTf}
            limit={radarLimit}
            onChangeLimit={setRadarLimit}
            includeNonCrypto={radarIncludeNonCrypto}
            onChangeIncludeNonCrypto={setRadarIncludeNonCrypto}
            autoScanMinutes={autoScanMinutes}
            onChangeAutoScanMinutes={handleChangeAutoScanMinutes}
            collectEnabled={collectEnabled}
            onChangeCollectEnabled={setCollectEnabled}
            scanning={radarScanning}
            progress={radarProgress}
            items={radarItems}
            lastScanAt={radarLastScanAt}
            nextScanAt={radarNextScanAt}
            usedDemo={radarUsedDemo}
            error={radarError}
            collection={marketCollection}
            onStartScan={() => void startRadarScan()}
            onStopScan={stopRadarScan}
            onClearCollection={() => void clearMarketCollectionFile().then(setMarketCollection)}
            onSelectInstrument={(id, tf) => {
              setActiveTab('estado');
              void loadInstrument(id, tf);
            }}
          />
        )}

        {activeTab === 'alertas' && (
          <Alerts
            instId={instId}
            activeTf={activeTf}
            analysis={activeAnalysis}
            alerts={alerts}
            prefs={alertPrefs}
            onUpdatePrefs={setAlertPrefs}
            onClearAlerts={() => setAlerts([])}
          />
        )}

        {activeTab === 'arquitectura' && (
          <Suspense
            fallback={
              <div className="rounded-xl border border-white/[0.08] bg-[#111720] p-6 text-xs text-slate-400">
                Cargando Arquitectura…
              </div>
            }
          >
            <LazyArchitecture
              instId={instId}
              activeTf={activeTf}
              connectionMode={connectionMode}
              closedCandles={activeBucket.closedCandles}
              analysis={activeAnalysis}
            />
          </Suspense>
        )}

        {activeTab === 'manual' && (
          <Suspense
            fallback={
              <div className="rounded-xl border border-white/[0.08] bg-[#111720] p-6 text-xs text-slate-400">
                Cargando Manual…
              </div>
            }
          >
            <LazyManual
              instId={instId}
              activeTf={activeTf}
              connectionMode={connectionMode}
              closedCount={activeBucket.closedCandles.length}
              analysis={activeAnalysis}
            />
          </Suspense>
        )}
      </main>
    </div>
  );
}
