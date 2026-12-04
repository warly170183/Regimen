export type Timeframe = '15m' | '1H' | '4H' | '1Dutc';

export interface TimeframeConfig {
  id: Timeframe;
  label: string;
  bar: Timeframe;
  durationMs: number;
}

export type RegimeState = 'alcista' | 'bajista' | 'rango' | 'transicion';

export type VolatilityLabel = 'compresion' | 'normal' | 'alta';

export type CriterionReading = 'tendencia' | 'rango' | 'neutro';

export type ConnectionMode = 'live' | 'rest' | 'reconnecting' | 'demo' | 'error';

export type TabId =
  | 'estado'
  | 'validacion'
  | 'registro'
  | 'radar'
  | 'alertas'
  | 'arquitectura'
  | 'manual';

export interface Candle {
  ts: number; // open timestamp in ms
  o: number;
  h: number;
  l: number;
  c: number;
  vol: number;
  confirm: boolean;
}

export interface PivotPoint {
  index: number;
  ts: number;
  price: number;
  type: 'high' | 'low';
}

export interface RangeBox {
  ceiling: number;
  floor: number;
  outside: boolean;
  highCount: number;
  lowCount: number;
}

export interface CriterionDetail {
  key: 'structure' | 'adx' | 'emas' | 'choppiness' | 'er';
  name: string;
  rawValue: number;
  displayValue: string;
  subscore: number; // 0..1
  weight: number;
  contribution: number;
  reading: CriterionReading;
}

export interface IndicatorSnapshot {
  ema20: number;
  ema50: number;
  ema200: number;
  atr: number;
  plusDI: number;
  minusDI: number;
  adx: number;
  choppiness: number;
  er: number;
  structure: -1 | 0 | 1;
  emaDirection: -1 | 0 | 1;
  emaSlope: number;
}

export interface VolatilitySnapshot {
  ratio: number; // ATR / close
  percentile: number; // 0..100
  label: VolatilityLabel;
}

export interface BarAnalysis {
  index: number;
  ts: number;
  close: number;
  state: RegimeState;
  prevState: RegimeState;
  candidate: RegimeState;
  pendingCandidate: RegimeState | null;
  pendingCount: number;
  stableBars: number;
  strength: number; // S: 0..100
  direction: number; // D: -100..+100
  confluence: number | null;
  indicators: IndicatorSnapshot;
  criteria: CriterionDetail[];
  volatility: VolatilitySnapshot;
  rangeBox: RangeBox | null;
}

export interface HmmResult {
  stateIndex: number;
  label: 'alcista' | 'bajista' | 'rango';
  probability: number; // 0..1
  displayProbability: string; // e.g. "74 %" or ">99 %"
  comparison: 'coincide' | 'discrepa' | null;
  anchorTs: number | null;
}

export interface AnalysisSummary {
  sufficient: boolean;
  closedCount: number;
  bars: BarAnalysis[];
  latest: BarAnalysis | null;
  pivots: PivotPoint[];
  ema20Series: Array<{ ts: number; value: number }>;
  ema50Series: Array<{ ts: number; value: number }>;
  ema200Series: Array<{ ts: number; value: number }>;
  adxSeries: Array<{ ts: number; value: number }>;
  stateSeries: Array<{ ts: number; state: RegimeState }>;
  exhaustionIndices: number[];
  exhaustionActive: boolean;
  jumpSeries: Array<{ ts: number; state: 'alcista' | 'bajista' | 'rango' }>;
  jumpLatest: 'alcista' | 'bajista' | 'rango' | null;
  hmmLatest: HmmResult | null;
  hmmSeries: Array<HmmResult | null>;
}

export interface FreshnessStatus {
  tf: Timeframe;
  delayed: boolean;
  silent: boolean;
  lastClosedTs: number | null;
  lastReceivedAt: number | null;
  delaySeconds: number;
  silentSeconds: number;
}

export interface HorizonComparison {
  horizon: 5 | 10 | 20;
  cases: number;
  meanAtr: number;
  baselineMeanAtr: number;
  diffAtr: number;
  ci95Atr: number;
  verdict: 'Pocos casos' | 'Mejor' | 'Peor' | 'Sin diferencia';
}

export interface StateValidationGroup {
  state: 'alcista' | 'bajista' | 'rango';
  horizons: HorizonComparison[];
  delayBarsMedian?: number;
  delayAtrMedian?: number;
}

export interface ConfirmationReport {
  confirmN: number;
  totalBars: number;
  distribution: Record<RegimeState, number>; // percentages 0..100
  avgDuration: Record<RegimeState, number>;
  changesPer100: number;
  groups: StateValidationGroup[];
}

export interface ExtraFilterRow {
  id: string;
  label: string;
  targetState: 'alcista' | 'bajista' | 'rango';
  horizons: HorizonComparison[];
}

export interface ValidationReport {
  instId: string;
  tf: Timeframe;
  closedCount: number;
  conf3: ConfirmationReport;
  conf5: ConfirmationReport;
  extras: ExtraFilterRow[];
}

export interface LiveLogEntry {
  id: string;
  kind: 'close' | 'followup';
  instId: string;
  tf: Timeframe;
  openTs: number;
  recordedAt: number;
  state: RegimeState;
  prevState: RegimeState;
  close: number;
  atr: number;
  confluence: number | null;
  strength: number;
  direction: number;
  volatility: VolatilityLabel;
  engineVersion: string;
  exhaustion: boolean;
  hmmLabel: 'alcista' | 'bajista' | 'rango' | null;
  hmmProb: number | null;
  jumpState: 'alcista' | 'bajista' | 'rango' | null;
  jumpLambda: number;
  prevHash: string;
  hash: string;
}

export type AlertType = 'cambio' | 'agotamiento' | 'atrasado';

export interface AlertItem {
  id: string;
  dedupeKey: string;
  type: AlertType;
  instId: string;
  tf: Timeframe;
  candleTs: number;
  createdAt: number;
  title: string;
  detail: string;
  state?: RegimeState;
  prevState?: RegimeState;
}

export interface RadarItem {
  instId: string;
  symbol: string;
  category: 'cripto' | 'otro';
  vol24hUsd: number;
  lastPrice: number;
  tf: Timeframe;
  state: RegimeState;
  strength: number;
  direction: number;
  confluence: number | null;
  volatility: VolatilityLabel;
  exhaustion: boolean;
  scannedAt: number;
  /** Apertura de la vela cerrada analizada. */
  openTs: number;
}

export type AutoScanInterval = 0 | 1 | 5;

export interface CollectedMarketRow {
  scanId: string;
  scannedAt: number;
  tf: Timeframe;
  instId: string;
  symbol: string;
  state: RegimeState;
  strength: number;
  direction: number;
  confluence: number | null;
  lastPrice: number;
  vol24hUsd: number;
  volatility: VolatilityLabel;
  exhaustion: boolean;
  isDemo: boolean;
  openTs: number;
  engineVersion: string;
}

export interface CollectedScanCycle {
  scanId: string;
  scannedAt: number;
  tf: Timeframe;
  count: number;
  isDemo: boolean;
  distribution: Record<RegimeState, number>;
}

export interface RegimenSnapshot {
  version: string;
  instId: string;
  activeTf: Timeframe;
  connectionMode: ConnectionMode;
  isDemo: boolean;
  errorMessage: string | null;
  jumpLambda: number;
  timeframes: Record<
    Timeframe,
    {
      closedCount: number;
      formingCandle: Candle | null;
      analysis: AnalysisSummary | null;
      freshness: FreshnessStatus;
    }
  >;
}
