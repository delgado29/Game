import { save } from '../core/save';
import { pick } from '../core/i18n';
import { medalCount } from './career';
import { PHOTO_GOALS } from './photos';

export type AchCat = 'climb' | 'jobs' | 'air' | 'finds' | 'feats';
export interface AchDef {
  id: string; cat: AchCat; en: string; es: string;
  /** Description; `{n}` is replaced by the next threshold for counters. */ descEn: string; descEs: string;
  /** Counters climb through these thresholds (bronze, silver, gold). Feats have none. */ tiers?: number[];
  value?: () => number;
  /** Credits and XP per tier (counters) or for the single unlock (feats). */ pay: [number, number][];
}
/** Each tier pays more than the last: the longer you play, the bigger the cheques. */
const TIER_PAY: [number, number][] = [[60, 30], [180, 80], [500, 200]];
const FEAT: [number, number][] = [[120, 60]], HARD: [number, number][] = [[250, 120]];
const restored = () => Object.keys(save.completed).length;

export const ACHIEVEMENTS: AchDef[] = [
  { id: 'vertical', cat: 'climb', en: 'Vertical', es: 'Vertical', descEn: 'Climb {n} vertical metres', descEs: 'Escala {n} metros verticales', tiers: [1000, 5000, 20000], value: () => save.stats.meters, pay: TIER_PAY },
  { id: 'anchors', cat: 'climb', en: 'Click, click', es: 'Clic, clic', descEn: 'Clip {n} anchors', descEs: 'Ancla {n} veces', tiers: [100, 500, 2000], value: () => save.stats.clips, pay: TIER_PAY },
  { id: 'towers', cat: 'climb', en: 'Back on the air', es: 'De vuelta al aire', descEn: 'Restore {n} towers', descEs: 'Restaura {n} torres', tiers: [1, 2, 3], value: restored, pay: TIER_PAY },
  { id: 'medals', cat: 'climb', en: 'Decorated', es: 'Condecorado', descEn: 'Earn {n} tower medals', descEs: 'Gana {n} medallas de torre', tiers: [3, 6, 12], value: medalCount, pay: TIER_PAY },
  { id: 'contracts', cat: 'jobs', en: 'On call', es: 'De guardia', descEn: 'Finish {n} contracts', descEs: 'Completa {n} contratos', tiers: [5, 25, 100], value: () => save.stats.contracts, pay: TIER_PAY },
  { id: 'earned', cat: 'jobs', en: 'Paid in full', es: 'Pagado al completo', descEn: 'Earn {n} ¢ in total', descEs: 'Gana {n} ¢ en total', tiers: [1000, 10000, 50000], value: () => save.stats.earned, pay: TIER_PAY },
  { id: 'photos', cat: 'jobs', en: 'Nobody will believe this', es: 'Nadie se lo va a creer', descEn: 'Take {n} photos on the towers', descEs: 'Haz {n} fotos en las torres', tiers: [10, 50, 200], value: () => save.stats.photos, pay: TIER_PAY },
  { id: 'jumps', cat: 'air', en: 'The quick way down', es: 'El camino rápido', descEn: 'Jump {n} times', descEs: 'Salta {n} veces', tiers: [1, 10, 50], value: () => save.stats.jumps, pay: TIER_PAY },
  { id: 'landings', cat: 'air', en: 'Feet first', es: 'De pie', descEn: 'Make {n} clean landings', descEs: 'Haz {n} aterrizajes limpios', tiers: [1, 10, 40], value: () => save.stats.cleanLandings, pay: TIER_PAY },
  { id: 'pages', cat: 'finds', en: 'Unit 2', es: 'Unidad 2', descEn: 'Find {n} logbook pages', descEs: 'Encuentra {n} páginas de bitácora', tiers: [1, 3, 5], value: () => save.pages.length, pay: TIER_PAY },
  { id: 'fragments', cat: 'finds', en: 'Carrier wave', es: 'Onda portadora', descEn: 'Capture {n} signal fragments', descEs: 'Captura {n} fragmentos de señal', tiers: [1, 2, 4], value: () => save.fragments.length, pay: TIER_PAY },
  { id: 'firstCatch', cat: 'feats', en: 'That is what it is for', es: 'Para eso está', descEn: 'Have the harness catch a fall', descEs: 'Que el arnés detenga una caída', pay: FEAT },
  { id: 'cutCross', cat: 'feats', en: 'No safety net', es: 'Sin red', descEn: 'Climb all the way through a cut cable section', descEs: 'Atraviesa entero un tramo de cable cortado', pay: HARD },
  { id: 'heavyTop', cat: 'feats', en: 'Pack mule', es: 'Mula de carga', descEn: 'Reach a top platform carrying 9.5 kg or more', descEs: 'Llega a una plataforma superior con 9,5 kg o más', pay: HARD },
  { id: 'quick', cat: 'feats', en: 'Quick hands', es: 'Manos rápidas', descEn: 'Finish a job in under half the par time', descEs: 'Termina un trabajo en menos de la mitad del tiempo par', pay: HARD },
  { id: 'nightShift', cat: 'feats', en: 'Graveyard shift', es: 'Turno de madrugada', descEn: 'Finish a night shift', descEs: 'Termina un turno de noche', pay: FEAT },
  { id: 'nearStrike', cat: 'feats', en: 'Too close', es: 'Demasiado cerca', descEn: 'Be on a tower when lightning strikes within 450 m', descEs: 'Estar en una torre cuando cae un rayo a menos de 450 m', pay: FEAT },
  { id: 'stormJump', cat: 'feats', en: 'Bad idea', es: 'Mala idea', descEn: 'Jump in a storm and land', descEs: 'Salta en plena tormenta y aterriza', pay: HARD },
  { id: 'bullseye', cat: 'feats', en: 'Parking spot', es: 'Aparcado', descEn: 'Land cleanly within 6 m of the van', descEs: 'Aterriza limpio a menos de 6 m de la furgoneta', pay: HARD },
  { id: 'maxedOut', cat: 'feats', en: 'Top of the line', es: 'Lo mejor de lo mejor', descEn: 'Upgrade any gear to level III', descEs: 'Mejora cualquier equipo a nivel III', pay: FEAT },
  { id: 'cleanSweep', cat: 'feats', en: 'Clean sweep', es: 'Pleno', descEn: 'Earn all four medals on one tower', descEs: 'Gana las cuatro medallas de una torre', pay: HARD },
  { id: 'allPhotos', cat: 'feats', en: 'Portfolio', es: 'Portafolio', descEn: 'Complete every photo assignment', descEs: 'Completa todos los encargos fotográficos', pay: HARD },
];
export const CATS: { id: AchCat; en: string; es: string }[] = [
  { id: 'climb', en: 'Climbing', es: 'Escalada' }, { id: 'jobs', en: 'Work', es: 'Trabajo' }, { id: 'air', en: 'Parachute', es: 'Paracaídas' },
  { id: 'finds', en: 'Secrets', es: 'Secretos' }, { id: 'feats', en: 'Feats', es: 'Hazañas' },
];
export const achById = (id: string) => ACHIEVEMENTS.find((a) => a.id === id)!;
/** Tiers reached (0..3 for counters, 0..1 for feats). */
export const achLevel = (id: string) => save.achievements[id] ?? 0;
export const achMax = (a: AchDef) => a.tiers?.length ?? 1;
export const achDesc = (a: AchDef) => { const lv = achLevel(a.id); const n = a.tiers ? a.tiers[Math.min(lv, a.tiers.length - 1)] : 0; return pick(a.descEn, a.descEs).replace('{n}', n.toLocaleString()); };
/** Everything the achievements have paid so far. */
export const achPaid = () => ACHIEVEMENTS.reduce((s, a) => s + a.pay.slice(0, achLevel(a.id)).reduce((t, [c]) => t + c, 0), 0);
export const achTotal = () => ACHIEVEMENTS.reduce((s, a) => s + achMax(a), 0);
export const achDone = () => ACHIEVEMENTS.reduce((s, a) => s + achLevel(a.id), 0);

export interface Unlock { def: AchDef; tier: number; credits: number; xp: number; }
const TIER_NAMES = [['Bronze', 'Bronce'], ['Silver', 'Plata'], ['Gold', 'Oro']];
export const unlockName = (u: Unlock) => (u.def.tiers ? `${pick(u.def.en, u.def.es)} · ${pick(TIER_NAMES[u.tier][0], TIER_NAMES[u.tier][1])}` : pick(u.def.en, u.def.es));
export const tierName = (i: number) => pick(TIER_NAMES[i][0], TIER_NAMES[i][1]);

/** Records new tiers for every counter (and the feats that follow from saved state). The caller pays out. */
export function checkCounters(): Unlock[] {
  const out: Unlock[] = [];
  for (const a of ACHIEVEMENTS) {
    if (!a.tiers || !a.value) continue; const v = a.value();
    while (achLevel(a.id) < a.tiers.length && v >= a.tiers[achLevel(a.id)]) { const tier = achLevel(a.id); save.achievements[a.id] = tier + 1; out.push({ def: a, tier, credits: a.pay[tier][0], xp: a.pay[tier][1] }); }
  }
  if (Object.values(save.medals).some((m) => m.length >= 4)) { const u = feat('cleanSweep'); if (u) out.push(u); }
  if (PHOTO_GOALS.every((g) => save.photoGoals.includes(g.id))) { const u = feat('allPhotos'); if (u) out.push(u); }
  if (Object.values(save.gearLv).some((l) => l >= 3)) { const u = feat('maxedOut'); if (u) out.push(u); }

  return out;
}
/** Records a one-off feat. Returns the unlock, or null if it was already done. */
export function feat(id: string): Unlock | null {
  const a = achById(id); if (!a || a.tiers || achLevel(id) >= 1) return null;
  save.achievements[id] = 1; return { def: a, tier: 0, credits: a.pay[0][0], xp: a.pay[0][1] };
}
