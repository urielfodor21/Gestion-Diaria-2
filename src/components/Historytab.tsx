import React, { useEffect, useMemo, useState } from 'react';
import { History, ArrowLeft, Printer, Lock, TrendingUp, TrendingDown } from 'lucide-react';
import { BranchConfig, Seller, SedeHistorySnapshot } from '../types';
import { fetchSedeHistory } from '../lib/sedeData';
import { calculateGlobalMetrics, calculateSellerMetrics } from '../utils/calculations';
import { countWorkingDays, formatPeriodName, getDaysInMonth } from '../utils/calendar';
import { formatARS, formatPercent } from '../utils/formatters';
import { BranchOverview } from './BranchOverview';
import { DailyClosingBoard } from './DailyClosingBoard';
import { DailySalesHistoryTable } from './DailySalesHistoryTable';
import { SellersDetailTab } from './SellersDetailTab';
import { QuickBoardView } from './QuickBoardView';

type SnapshotTab = 'pizarra' | 'vendedores' | 'vista-rapida';

const noop = () => {};

// Arma la configuración "congelada" de un mes ya cerrado: el mes se considera COMPLETO
// (el "día actual" es el último día del mes), así todos los cálculos (cumplimiento, ritmo,
// proyección) reflejan el cierre real del mes y no el día en que se guardó la foto.
function buildFrozenConfig(snap: SedeHistorySnapshot): BranchConfig {
  const lastDay = getDaysInMonth(snap.year, snap.month);
  return {
    ...snap.config,
    calendarYear: snap.year,
    calendarMonth: snap.month,
    periodName: formatPeriodName(snap.year, snap.month),
    totalWorkingDays: countWorkingDays(snap.year, snap.month),
    currentWorkingDay: lastDay,
    isSaturdayMode: false,
  };
}

// Último día del mes que tiene alguna venta cargada (para abrir la pizarra en ese día).
function lastDayWithSales(sellers: Seller[], fallback: number): number {
  let last = 0;
  sellers.forEach((s) => {
    Object.entries(s.dailySalesHistory || {}).forEach(([day, amount]) => {
      if ((Number(amount) || 0) > 0) last = Math.max(last, Number(day));
    });
  });
  return last > 0 ? last : fallback;
}

// ---------------------------------------------------------------------------
// Vista de un mes archivado: réplica de solo lectura de las pantallas de la app
// ---------------------------------------------------------------------------
const MonthSnapshot: React.FC<{ snap: SedeHistorySnapshot; onBack: () => void }> = ({ snap, onBack }) => {
  const frozenConfig = useMemo(() => buildFrozenConfig(snap), [snap]);
  const sellers = snap.sellers;
  const globalMetrics = useMemo(() => calculateGlobalMetrics(sellers, frozenConfig), [sellers, frozenConfig]);
  const sellerMetrics = useMemo(
    () => sellers.map((s) => calculateSellerMetrics(s, frozenConfig)),
    [sellers, frozenConfig]
  );

  const [tab, setTab] = useState<SnapshotTab>('pizarra');
  const [selectedDay, setSelectedDay] = useState<number>(() =>
    lastDayWithSales(sellers, frozenConfig.currentWorkingDay)
  );

  const tabBtn = (id: SnapshotTab, label: string) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
        tab === id ? 'bg-yellow-400 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-5">
      {/* Barra superior de la "foto" */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-900 border border-zinc-800 rounded-2xl p-3.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver al histórico</span>
          </button>
          <div>
            <div className="text-sm font-black text-zinc-100 flex items-center gap-2">
              <span>{frozenConfig.periodName}</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 text-[10px] font-bold">
                <Lock className="h-3 w-3" /> Solo lectura
              </span>
            </div>
            <div className="text-[11px] text-zinc-500">
              {snap.branchName} • Mes cerrado y archivado el {new Date(snap.archivedAt).toLocaleDateString('es-AR')}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-zinc-950 text-xs font-bold cursor-pointer"
          title="Imprimir o guardar esta pantalla como PDF"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>Imprimir / Guardar PDF</span>
        </button>
      </div>

      <div className="no-print inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
        {tabBtn('pizarra', 'Pizarra Diaria')}
        {tabBtn('vendedores', 'Vendedores')}
        {tabBtn('vista-rapida', 'Vista Rápida')}
      </div>

      {tab === 'pizarra' && (
        <>
          <BranchOverview
            config={frozenConfig}
            metrics={globalMetrics}
            onUpdateGlobalTarget={noop}
            onUpdateDailyTarget={noop}
            onUpdateSaturdayTarget={noop}
            onToggleSaturdayMode={noop}
            readOnly
          />
          <DailyClosingBoard
            sellers={sellers}
            sellerMetrics={sellerMetrics}
            globalMetrics={globalMetrics}
            config={frozenConfig}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onUpdateDailySale={noop}
            onUpdateDayTarget={noop}
            onResetDayTarget={noop}
            onAddSeller={noop}
            onUpdateArticulos={noop}
            onAdjustDebitosCount={noop}
            readOnly
            frozen
          />
          <DailySalesHistoryTable
            sellers={sellers}
            config={frozenConfig}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onUpdateDailySale={noop}
            readOnly
          />
        </>
      )}

      {tab === 'vendedores' && <SellersDetailTab sellerMetrics={sellerMetrics} />}

      {tab === 'vista-rapida' && (
        <QuickBoardView
          sellers={sellers}
          config={frozenConfig}
          globalMetrics={globalMetrics}
          onUpdateNote={noop}
          readOnly
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Solapa "Histórico": lista de meses archivados + vista de cada mes
// ---------------------------------------------------------------------------
export const HistoryTab: React.FC<{ sedeId: string }> = ({ sedeId }) => {
  const [entries, setEntries] = useState<SedeHistorySnapshot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setEntries(null);
    setError(null);
    setOpenId(null);
    fetchSedeHistory(sedeId)
      .then((list) => active && setEntries(list))
      .catch((err: any) => {
        if (!active) return;
        const msg: string = err?.message || '';
        setError(
          /sede_history|relation|does not exist|schema cache/i.test(msg)
            ? 'Todavía no existe la tabla del histórico en la base de datos (sede_history). Hay que correr el archivo supabase/sede_history.sql en Supabase → SQL Editor.'
            : msg || 'No se pudo cargar el histórico.'
        );
      });
    return () => {
      active = false;
    };
  }, [sedeId]);

  const opened = entries?.find((e) => e.id === openId) || null;
  if (opened) return <MonthSnapshot snap={opened} onBack={() => setOpenId(null)} />;

  return (
    <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <History className="h-4 w-4 text-yellow-400" />
        <h2 className="text-sm font-bold text-zinc-200">Histórico de meses anteriores</h2>
      </div>
      <p className="text-xs text-zinc-500 mb-4">
        Cada mes cerrado queda guardado tal cual estaba la pizarra. Tocá un mes para verlo con todos sus datos.
      </p>

      {error && (
        <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-400">{error}</div>
      )}

      {!error && entries === null && <p className="text-xs text-zinc-500">Cargando histórico...</p>}

      {entries !== null && entries.length === 0 && (
        <p className="text-xs text-zinc-500">
          Todavía no hay meses archivados — se van a ir guardando solos cada vez que empiece un mes nuevo.
        </p>
      )}

      {entries !== null && entries.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => {
            const frozen = buildFrozenConfig(entry);
            const m = calculateGlobalMetrics(entry.sellers, frozen);
            const reached = m.completionPercent >= 100;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setOpenId(entry.id)}
                className="text-left bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-yellow-400/50 rounded-xl p-4 transition cursor-pointer"
              >
                <div className="text-sm font-black text-zinc-100">{frozen.periodName}</div>
                <div className="mt-2 text-lg font-mono font-black text-yellow-400">{formatARS(m.totalSales)}</div>
                <div className="text-[11px] text-zinc-500 font-mono">de {formatARS(m.totalTarget)}</div>
                <div
                  className={`mt-2 inline-flex items-center gap-1 text-xs font-bold ${
                    reached ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {reached ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                  <span>{formatPercent(m.completionPercent)} del objetivo</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
