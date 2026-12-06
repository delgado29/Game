import type { WeatherPhase } from '../world/weather';

export interface RadioLine { at: 'start' | 'alt' | 'descentAlt' | 'repaired' | 'clipped' | 'firstPlatform' | 'cut' | 'strange' | 'stepOnTop' | 'landed' | 'ice' | 'clouds' | 'jump' | 'chuteLand'; value?: number; en: string; es: string; who?: 'dispatch' | 'you' | 'unknown'; }

/** The landscape around a tower. Heights are metres relative to the tower base. */
export interface SiteSpec {
  seed: number;
  /** ridge: rolling hills with the tower on a saddle; summit: the tower on a peak, everything falls away. */
  shape: 'ridge' | 'summit';
  /** Height multiplier for the hills. */ relief: number;
  /** How far the land drops away from the tower within ~450 m (a mast on a crest). */ crest?: number;
  /** No trees above this height. */ treeLine: number;
  /** Ground turns to snow above this height. */ snowLine?: number;
  /** Tree density multiplier. */ forest: number;
  palette: 'forest' | 'dark' | 'alpine';
  /** Where people live: lights come on when the tower is restored. */
  settlement: { kind: 'town' | 'siding' | 'city'; x: number; z: number; r: number; y: number };
  lake?: { x: number; z: number; r: number };
  /** A railway crossing the valley along x at this z. */ rail?: number;
  /** Height of a dense cloud layer the climb passes through. */ cloudDeck?: number;
}

export interface TowerSpec {
  id: string; name: string; en: string; es: string; height: number; baseWidth: number; topWidth: number;
  platforms: number[];                     // heights of rest platforms (the top one is added automatically)
  anchorSpacing: number;
  cutAnchors: [number, number][];          // height ranges where the safety cable is cut (no anchors)
  brokenRungs: number[];                   // approximate heights of rungs that will snap
  electrical: number[];                    // heights of live junction boxes beside the ladder
  dishes: number[];
  sunElev: number; sunAzimuth: number; sunRate: number; // radians and radians/second (sun moves during the climb)
  weather: WeatherPhase[]; story: RadioLine[];
  reward: number; requires: string[]; unlocks?: string;
  sabotaged: boolean;
  /** Target time in seconds for the Under Par medal. */ par: number;
  /** Position on the network map (viewBox 600x380). */ map: { x: number; y: number };
  /** Rungs above this height are iced over. */ iceAbove?: number;
  /** Guyed mast: constant width with tensioned stay cables. */ guyed?: boolean;
  collectibles: Collectible[];
  site: SiteSpec;
}

/** Things to find on platforms. `platform` indexes the sorted platform list (the top is last); `corner` is 0..3. */
export interface Collectible { id: string; kind: 'page' | 'fragment'; platform: number; corner: number; en?: string; es?: string; titleEn?: string; titleEs?: string; }
