export type Origin = 'imported' | 'draft' | 'person';
/** draft: nobody has checked it. question: needs a decision. reviewed: a named person has approved it. */
export type Status = 'draft' | 'question' | 'reviewed';
export const STATUSES: Status[] = ['draft', 'question', 'reviewed'];

export interface Surah { n: number; ar: string; name: string; meaning: string; place: string; ayahs: number; ar_text: string[]; ur: string[]; en: string[] }
export interface Quran { sources: { ar: string; ur: string; en: string }; juz: [number, number][]; ruku: [number, number][]; surahs: Surah[] }

export interface Section { id: number; surah: number; first: number; last: number; theme: string; label: string }
export interface Couplet {
  id: number; surah: number;
  /** Ayahs this couplet speaks to. 0 means the opening Bismillah. */
  from: number; to: number; position: number;
  a: string; b: string;
  origin: Origin; source: string; note: string;
  status: Status; reviewer: string; reviewedAt: string; updatedAt: string;
}
export interface Version { id: number; a: string; b: string; savedAt: string }
export interface SurahProgress { n: number; covered: number; reviewed: number; couplets: number; questions: number }
export interface SurahContent { sections: Section[]; couplets: Couplet[] }
export type CoupletPatch = Partial<Pick<Couplet, 'a' | 'b' | 'from' | 'to' | 'source' | 'note'>>;

export interface NewCouplet { surah: number; from: number; to: number; a: string; b: string; source: string; note?: string; origin: Origin; key?: string }
export interface NewSection { surah: number; first: number; last: number; theme: string; label: string }
export interface Batch { batch: number; revision: number; sections: NewSection[]; couplets: (NewCouplet & { key: string })[] }

/** A surah's name in the letter forms Urdu and Punjabi use. */
export const urduName = (s: Pick<Surah, 'ar'>): string => s.ar.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ه/g, 'ہ').replace(/ة/g, 'ۃ');
export const folderName = (s: Pick<Surah, 'n' | 'name'>): string => `${String(s.n).padStart(2, '0')} - ${s.name.replace(/[<>:"/\\|?*]/g, '')}`;
