import React, { useState } from 'react';
import { PRESET_INSTRUMENTS } from '../config';
import type { ConnectionMode } from '../types';

interface HeaderProps {
  instId: string;
  connectionMode: ConnectionMode;
  errorMessage: string | null;
  onSelectInstrument: (instId: string) => void;
}

const CONNECTION_DISPLAY: Record<
  ConnectionMode,
  { label: string; dotColor: string; textColor: string }
> = {
  live: { label: 'En vivo', dotColor: '#2fbf8f', textColor: 'text-[#2fbf8f]' },
  rest: { label: 'REST', dotColor: '#e8b44a', textColor: 'text-[#e8b44a]' },
  reconnecting: {
    label: 'Reconectando',
    dotColor: '#e8b44a',
    textColor: 'text-[#e8b44a]',
  },
  demo: {
    label: 'DEMO · datos simulados',
    dotColor: '#94a3b8',
    textColor: 'text-amber-300',
  },
  error: { label: 'Error OKX', dotColor: '#ef5d6c', textColor: 'text-[#ef5d6c]' },
};

export const Header: React.FC<HeaderProps> = ({
  instId,
  connectionMode,
  errorMessage,
  onSelectInstrument,
}) => {
  const [customInput, setCustomInput] = useState('');
  const conn = CONNECTION_DISPLAY[connectionMode];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customInput.trim().toUpperCase();
    if (!cleaned) return;
    const normalized = cleaned.includes('-') ? cleaned : `${cleaned}-USDT-SWAP`;
    onSelectInstrument(normalized);
    setCustomInput('');
  };

  return (
    <header className="border-b border-white/[0.08] bg-[#0b0f14]">
      <div className="mx-auto max-w-6xl px-4 py-3">
        {/* Top row: Brand + Real connection status */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-3 min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              RÉGIMEN
            </h1>
            <span className="hidden sm:inline text-xs text-slate-400 truncate">
              Clasificador de mercado OKX
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-xs font-medium">
            {connectionMode === 'live' && (
              <span
                className="inline-block h-2 w-2 rounded-full bg-[#2fbf8f]"
                aria-hidden="true"
              />
            )}
            <span className={`${conn.textColor} whitespace-nowrap`}>
              {conn.label}
            </span>
          </div>
        </div>

        {/* Error banner when OKX returns an explicit API error */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-2.5 rounded-lg border border-[#ef5d6c]/40 bg-[#ef5d6c]/10 px-3 py-2 text-xs text-[#fca5a5]"
          >
            <span className="font-semibold text-[#ef5d6c]">OKX: </span>
            {errorMessage}
          </div>
        )}

        {/* Instrument selector strip + custom input */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
            role="group"
            aria-label="Instrumentos principales"
          >
            {PRESET_INSTRUMENTS.map((item) => {
              const active = instId === item.instId;
              return (
                <button
                  key={item.instId}
                  type="button"
                  onClick={() => onSelectInstrument(item.instId)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2fbf8f] ${
                    active
                      ? 'bg-[#1c2533] text-white border border-white/20'
                      : 'bg-[#111720] text-slate-400 border border-white/[0.06] hover:text-white hover:border-white/15'
                  }`}
                >
                  {item.symbol}
                </button>
              );
            })}
            {!PRESET_INSTRUMENTS.some((p) => p.instId === instId) && (
              <span className="min-h-[40px] inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#1c2533] text-white border border-white/20 whitespace-nowrap shrink-0">
                {instId}
              </span>
            )}
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-2 shrink-0">
            <label htmlFor="custom-inst-input" className="sr-only">
              Otro instrumento de OKX
            </label>
            <input
              id="custom-inst-input"
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Otro (ej. DOGE o ARB-USDT-SWAP)"
              className="min-h-[40px] w-full sm:w-56 rounded-lg border border-white/[0.08] bg-[#111720] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#2fbf8f]/60 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[40px] rounded-lg border border-white/[0.1] bg-[#171f2b] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cargar
            </button>
          </form>
        </div>
      </div>
    </header>
  );
};
