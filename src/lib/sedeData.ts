import { supabase } from './supabaseClient';
import { BranchConfig, Seller, SedeSummary, UserProfile, SedeHistorySnapshot } from '../types';
import { INITIAL_BRANCH_CONFIG, INITIAL_SELLERS } from '../data/initialData';
import { getAutoPeriodInfo } from '../utils/calendar';

export interface SedeState {
  id: string;
  name: string;
  config: BranchConfig;
  sellers: Seller[];
}

// Serializa un valor ordenando las claves de los objetos. Postgres (jsonb) reordena las claves
// al guardar, así que para comparar "lo que guardé" con "lo que me devuelve Realtime" hay que
// compararlos en forma canónica y no como texto crudo.
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value) ?? 'null';
}

export function canonicalSedeState(config: BranchConfig, sellers: Seller[]): string {
  return stableStringify({ config, sellers });
}

export async function fetchAccessibleSedes(profile: UserProfile): Promise<SedeSummary[]> {
  if (!supabase) return [];
  let query = supabase.from('sedes').select('id,name,updated_at').order('name', { ascending: true });
  if (profile.role !== 'administrador') {
    query = query.in('id', profile.sedeIds.length > 0 ? profile.sedeIds : ['00000000-0000-0000-0000-000000000000']);
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((r) => ({ id: r.id, name: r.name, updatedAt: r.updated_at }));
}

export async function fetchSede(sedeId: string): Promise<SedeState | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('sedes')
    .select('id,name,config,sellers')
    .eq('id', sedeId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { id: data.id, name: data.name, config: data.config as BranchConfig, sellers: data.sellers as Seller[] };
}

export async function saveSede(sedeId: string, config: BranchConfig, sellers: Seller[]) {
  if (!supabase) return;
  const { error } = await supabase.from('sedes').update({ config, sellers }).eq('id', sedeId);
  if (error) throw error;
}

export function subscribeToSede(sedeId: string, onChange: (state: { config: BranchConfig; sellers: Seller[] }) => void) {
  if (!supabase) return () => {};
  const channel = supabase
    .channel(`sede-${sedeId}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'sedes', filter: `id=eq.${sedeId}` },
      (payload) => {
        const row = payload.new as { config?: BranchConfig; sellers?: Seller[] };
        if (row.config && row.sellers) onChange({ config: row.config, sellers: row.sellers });
      }
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

// Crear una sede nueva (solo Administrador, según las políticas de RLS).
// Arranca directo con el período comercial (año/mes/día) de HOY, calculado solo.
export async function createSede(name: string): Promise<SedeSummary> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  const auto = getAutoPeriodInfo();
  const { data, error } = await supabase
    .from('sedes')
    .insert({
      name,
      config: {
        ...INITIAL_BRANCH_CONFIG,
        branchName: name,
        calendarYear: auto.year,
        calendarMonth: auto.month,
        periodName: auto.periodName,
        totalWorkingDays: auto.totalWorkingDays,
        currentWorkingDay: auto.day,
      },
      sellers: INITIAL_SELLERS,
    })
    .select('id,name,updated_at')
    .single();
  if (error) throw error;
  return { id: data.id, name: data.name, updatedAt: data.updated_at };
}

// ==================== Histórico mensual ====================

// Guarda una "foto" completa del mes (config + vendedores) antes de resetear la
// pizarra para el mes nuevo, así no se pierde la información.
//
// IMPORTANTE: si esta función lanza un error, quien la llama NO debe resetear las
// ventas (ver App.tsx). Primero se asegura que el mes esté a salvo en la base, recién
// después se vacía la pizarra.
export async function archiveSedeMonth(sedeId: string, config: BranchConfig, sellers: Seller[]) {
  if (!supabase) throw new Error('Supabase no está configurado.');
  if (!config.calendarYear || !config.calendarMonth) return;

  // Si dos dispositivos abren la app a la vez el día 1, evitamos archivar el mismo mes dos veces.
  const { data: existing, error: existingErr } = await supabase
    .from('sede_history')
    .select('id')
    .eq('sede_id', sedeId)
    .eq('year', config.calendarYear)
    .eq('month', config.calendarMonth)
    .limit(1);
  if (existingErr) throw existingErr;
  if (existing && existing.length > 0) return;

  const { error } = await supabase.from('sede_history').insert({
    sede_id: sedeId,
    year: config.calendarYear,
    month: config.calendarMonth,
    branch_name: config.branchName,
    config,
    sellers,
  });
  if (error) throw error;
}

// Lista de meses archivados de una sede, con los datos completos de cada uno
// (config + vendedores) para poder mostrar el "screenshot" de cada mes.
export async function fetchSedeHistory(sedeId: string): Promise<SedeHistorySnapshot[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('sede_history')
    .select('id, year, month, branch_name, archived_at, config, sellers')
    .eq('sede_id', sedeId)
    .order('year', { ascending: false })
    .order('month', { ascending: false });
  if (error) throw error;
  return (data || []).map((r) => ({
    id: r.id,
    year: r.year,
    month: r.month,
    branchName: r.branch_name,
    archivedAt: r.archived_at,
    config: r.config as BranchConfig,
    sellers: (r.sellers || []) as Seller[],
  }));
}
