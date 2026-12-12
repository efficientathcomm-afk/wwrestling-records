import React, { useEffect, useMemo, useState } from 'react';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import {
  getFirestore,
  collection,
  getDocs,
  writeBatch,
  doc,
  setDoc,
  deleteDoc
} from 'firebase/firestore';
import {
  Trophy,
  Calendar,
  Search,
  X,
  Upload,
  ArrowRight,
  Home,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Database,
  Users,
  Flag,
  Layers,
  Trash2,
  BookOpen,
  Cloud,
  CloudOff,
  Swords,
  ClipboardList,
  ExternalLink,
  Download,
  GitMerge,
  UserPlus,
  Check,
  FileSpreadsheet
} from 'lucide-react';

// Safe Lucide icon renderer (prevents React 18 UMD/ESM object-as-child errors)
function renderLucideIcon(IconComp, className = 'h-4 w-4') {
  if (!IconComp) return null;
  if (React.isValidElement(IconComp)) {
    return React.cloneElement(IconComp, { className });
  }
  if (typeof IconComp === 'function' || (typeof IconComp === 'object' && IconComp.$$typeof)) {
    const Comp = IconComp;
    return <Comp className={className} />;
  }
  return null;
}

// ============================================================================
// 0. FIREBASE INITIALIZATION & CONSTANTS (Women's Wrestling Command Hub)
// ============================================================================
const firebaseConfig = {
  apiKey: "AIzaSyCBZvYky6PQMylACf3cPFj7vQ-u15vfNbE",
  authDomain: "wwrestling-records.firebaseapp.com",
  projectId: "wwrestling-records",
  storageBucket: "wwrestling-records.firebasestorage.app",
  messagingSenderId: "251875623450",
  appId: "1:251875623450:web:33390a6450f486e4b187a3",
  measurementId: "G-V5F2CNGQLR"
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const auth = getAuth(app);
const db = getFirestore(app);

// Isolated Women's Wrestling collections so Men's & Women's records stay separate
const ROSTER_COLLECTION = 'wwrest_roster';
const COMP_COLLECTION = 'wwrest_competitions';
const EVENTS_COLLECTION = 'wwrest_events';
const SEASONS_COLLECTION = 'wwrest_seasons';
const BOUTS_COLLECTION = 'wwrest_bouts';

// NCAA Women's Wrestling 10 Weight Classes (Rule 3.4.1)
const WEIGHT_CLASSES = ['103', '110', '117', '124', '131', '138', '145', '160', '180', '207'];
const WEIGHT_REGEX_STR = '(?:103|110|117|124|131|138|145|160|180|207)';
const DEFAULT_SEASON = '2026-27';

const LS_KEYS = {
  seasons: 'wwrest_seasons_v2',
  roster: 'wwrest_roster_v2',
  comps: 'wwrest_comps_v2',
  events: 'wwrest_events_v2',
  bouts: 'wwrest_bouts_v2'
};

const DEFAULT_SEASONS = [
  {
    seasonId: '2026-27',
    label: '2026-27',
    tdPoints: 2,
    techMargin: 10,
    periodsLabel: '2x3:00 Freestyle',
    weightClasses: WEIGHT_CLASSES,
    isActive: true
  },
  {
    seasonId: '2025-26',
    label: '2025-26',
    tdPoints: 2,
    techMargin: 10,
    periodsLabel: '2x3:00 Freestyle',
    weightClasses: WEIGHT_CLASSES,
    isActive: false
  }
];

const CLASS_PROGRESSION = {
  'Fr.': 'So.',
  'So.': 'Jr.',
  'Jr.': 'Sr.',
  'Sr.': 'Gr.',
  'Gr.': 'Gr.'
};

// ============================================================================
// 1. NORMALIZATION, IDENTITY & PARSER HELPERS
// ============================================================================
function slugifyId(prefix, val) {
  return (
    prefix +
    '_' +
    String(val || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
  );
}

function splitFirstLastName(fullName) {
  const clean = String(fullName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return { firstName: '', lastName: '' };
  const parts = clean.split(' ');
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  const suffixes = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']);
  if (parts.length >= 3 && suffixes.has(parts[parts.length - 1].toLowerCase())) {
    return {
      firstName: parts.slice(0, -2).join(' '),
      lastName: parts.slice(-2).join(' ')
    };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' ')
  };
}

function generateAliases(fullName) {
  const clean = String(fullName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return [];
  const { firstName, lastName } = splitFirstLastName(clean);
  const set = new Set([clean, clean.toLowerCase()]);
  if (firstName && lastName) {
    set.add(`${firstName[0]}. ${lastName}`);
    set.add(`${lastName}, ${firstName}`);
  }
  return Array.from(set);
}

function normalizePersonKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function resolveAthleteIdentity(rawName, allRoster) {
  const norm = normalizePersonKey(rawName);
  if (!norm) return { matchType: 'new', athlete: null, candidates: [] };

  for (const athlete of allRoster) {
    const pool = [athlete.name, ...(athlete.aliases || [])].map(normalizePersonKey);
    if (pool.includes(norm)) {
      return { matchType: 'exact', athlete, candidates: [athlete] };
    }
  }

  const parts = norm.split(' ');
  const firstInit = parts[0]?.[0] || '';
  const lastName = parts.slice(1).join(' ');

  const candidates = allRoster.filter((athlete) => {
    const aNorm = normalizePersonKey(athlete.name);
    if (levenshtein(norm, aNorm) <= 2) return true;
    const aParts = aNorm.split(' ');
    const aFirstInit = aParts[0]?.[0] || '';
    const aLastName = aParts.slice(1).join(' ');
    return Boolean(lastName && aLastName === lastName && firstInit && firstInit === aFirstInit);
  });

  if (candidates.length > 0) {
    return { matchType: 'fuzzy', athlete: candidates[0], candidates };
  }

  return { matchType: 'new', athlete: null, candidates: [] };
}

function canonicalizeEventTitle(rawTitle) {
  let clean = String(rawTitle || '').trim();
  clean = clean.replace(/^(vs\.?|at|@)\s+/i, '');
  clean = clean.replace(/^(19|20)\d{2}(?:-\d{2})?\s+/, '');
  clean = clean.replace(/\s+(19|20)\d{2}(?:-\d{2})?$/, '');
  clean = clean.replace(/\s+#\d+$/, '');
  return clean.replace(/\s+/g, ' ').trim();
}

function resolveCanonicalEventSeries(rawName, eventType, allSeries) {
  const canonicalTitle = canonicalizeEventTitle(rawName);
  const norm = normalizePersonKey(canonicalTitle);
  if (!norm) return { matchType: 'new', series: null, canonicalTitle };

  for (const s of allSeries) {
    const pool = [s.title, ...(s.aliases || [])].map(normalizePersonKey);
    if (pool.includes(norm)) {
      return { matchType: 'exact', series: s, canonicalTitle: s.title };
    }
  }

  const fuzzy = allSeries.find((s) => {
    const sNorm = normalizePersonKey(s.title);
    return (
      s.eventType === eventType &&
      (levenshtein(norm, sNorm) <= 3 || sNorm.includes(norm) || norm.includes(sNorm))
    );
  });

  if (fuzzy) {
    return { matchType: 'fuzzy', series: fuzzy, canonicalTitle };
  }

  return { matchType: 'new', series: null, canonicalTitle };
}

function normalizeWeightValue(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (WEIGHT_CLASSES.includes(digits)) return digits;
  return digits || '103';
}

function normalizeScheduleDate(rawDate, seasonId) {
  const s = String(rawDate || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const mFull = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (mFull) {
    const mm = mFull[1].padStart(2, '0');
    const dd = mFull[2].padStart(2, '0');
    const yy = mFull[3].length === 2 ? `20${mFull[3]}` : mFull[3];
    return `${yy}-${mm}-${dd}`;
  }
  const mShort = s.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (mShort) {
    const monthNum = Number(mShort[1]);
    const mm = mShort[1].padStart(2, '0');
    const dd = mShort[2].padStart(2, '0');
    const startYear = Number(String(seasonId || '2026-27').slice(0, 4)) || 2026;
    const year = monthNum >= 8 ? startYear : startYear + 1;
    return `${year}-${mm}-${dd}`;
  }
  return s;
}

function readLocalJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8;') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatDuration(sec) {
  if (sec == null || Number.isNaN(Number(sec)) || Number(sec) <= 0) return '';
  const total = Math.round(Number(sec));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function parseTimeToSec(timeStr) {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatDisplayDateMDY(dateStr) {
  const s = String(dateStr || '').trim();
  if (!s) return '';
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return `${Number(iso[2])}/${Number(iso[3])}/${iso[1]}`;
  }
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slash) {
    const yy = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${Number(slash[1])}/${Number(slash[2])}/${yy}`;
  }
  return s;
}

function getPlaceBadgeClass(placeStr) {
  const p = String(placeStr || '').toLowerCase();
  if (p.startsWith('1st')) return 'bg-amber-400 text-amber-950 border border-amber-500';
  if (p.startsWith('2nd')) return 'bg-slate-200 text-slate-900 border border-slate-400';
  if (p.startsWith('3rd')) return 'bg-orange-200 text-orange-950 border border-orange-400';
  return 'bg-rose-100 text-rose-950 border border-rose-300';
}

function compareEventsChronological(a, b) {
  const dateCmp = String(a?.date || '9999-99-99').localeCompare(String(b?.date || '9999-99-99'));
  if (dateCmp !== 0) return dateCmp;
  const orderA = a?.eventOrder != null ? Number(a.eventOrder) : 999;
  const orderB = b?.eventOrder != null ? Number(b.eventOrder) : 999;
  if (orderA !== orderB) return orderA - orderB;
  return String(a?.name || '').localeCompare(String(b?.name || ''));
}

function compareBoutsChronological(a, b) {
  const dateCmp = String(a?.date || '9999-99-99').localeCompare(String(b?.date || '9999-99-99'));
  if (dateCmp !== 0) return dateCmp;
  const evOrderA = a?.eventOrder != null ? Number(a.eventOrder) : 999;
  const evOrderB = b?.eventOrder != null ? Number(b.eventOrder) : 999;
  if (evOrderA !== evOrderB) return evOrderA - evOrderB;
  const boutCmp = (Number(a?.boutOrder) || 0) - (Number(b?.boutOrder) || 0);
  if (boutCmp !== 0) return boutCmp;
  return (Number(a?.roundOrder) || 0) - (Number(b?.roundOrder) || 0);
}

// ============================================================================
// 2. CSV & SCORE SHEET PARSERS (FLO CSV + TRACKWRESTLING DUAL PRINT SHEET)
// ============================================================================
function unwrapFormulaCell(cell) {
  let s = String(cell ?? '').trim();
  if (s.startsWith('="') && s.endsWith('"') && s.length >= 3) {
    s = s.slice(2, -1);
  }
  return s.replace(/""/g, '"').trim();
}

function parseDelimitedRows(rawText) {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '');
  const sampleLine =
    cleaned
      .split(/\r?\n/)
      .find((l) => l.trim().length > 0) || '';
  const tabCount = (sampleLine.match(/\t/g) || []).length;
  const commaCount = (sampleLine.match(/,/g) || []).length;
  const delim = tabCount > commaCount ? '\t' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(unwrapFormulaCell(field));
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(unwrapFormulaCell(field));
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(unwrapFormulaCell(field));
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(unwrapFormulaCell(field));
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.length > 0));
}

function getRoundSortOrder(roundName) {
  const r = String(roundName || '').toLowerCase();
  if (r.includes('pigtail') || r.includes('prelim')) return 5;
  if (r.includes('champ. round 1') || r.includes('champ. rd 1') || r === 'round 1' || r === 'rd 1') return 10;
  if (r.includes('cons. round 1') || r.includes('cons. rd 1')) return 15;
  if (r.includes('champ. round 2') || r.includes('champ. rd 2') || r === 'round 2' || r === 'rd 2') return 20;
  if (r.includes('cons. round 2') || r.includes('cons. rd 2')) return 25;
  if (r.includes('quarter')) return 30;
  if (r.includes('cons. round 3') || r.includes('cons. rd 3')) return 35;
  if (r.includes('cons. round 4') || r.includes('cons. rd 4')) return 40;
  if (r.includes('semi') && !r.includes('cons')) return 50;
  if (r.includes('cons. round 5') || r.includes('cons. rd 5')) return 55;
  if (r.includes('cons. semi')) return 60;
  if (r.includes('7th')) return 70;
  if (r.includes('5th')) return 75;
  if (r.includes('3rd')) return 80;
  if (r.includes('1st') || r.includes('final')) return 90;
  return 45;
}

function inferPlacementFromRound(roundName, result) {
  const r = String(roundName || '').toLowerCase();
  const isWin = result === 'W';
  if (r.includes('1st place') || r === 'final' || r === 'finals') return isWin ? '1st' : '2nd';
  if (r.includes('3rd place')) return isWin ? '3rd' : '4th';
  if (r.includes('5th place')) return isWin ? '5th' : '6th';
  if (r.includes('7th place')) return isWin ? '7th' : '8th';
  return '';
}

function parseFloScoreAndTime(rawResult, rawWinType) {
  const resText = String(rawResult || '').trim();
  const wt = String(rawWinType || '').trim().toUpperCase();

  const timeMatch = resText.match(/(\d{1,2}:\d{2})/);
  const timeStr = timeMatch ? timeMatch[1] : '';
  const durationSec = timeStr ? parseTimeToSec(timeStr) : null;

  const scoreMatch = resText.match(/(\d+\s*-\s*\d+)/);
  const scorePart = scoreMatch ? scoreMatch[1].replace(/\s+/g, '') : '';
  const [wPts, lPts] = scorePart ? scorePart.split('-').map(Number) : [null, null];

  const otMatch = resText.match(/\b(SV-\d+|SV|TB-\d+|TB|UTB|CRIT)\b/i);
  const otSuffix = otMatch ? ` ${otMatch[1].toUpperCase()}` : '';

  if (wt === 'BYE' || /^bye$/i.test(resText)) {
    return {
      method: 'BYE',
      scoreDetail: 'Bye',
      winnerScore: null,
      loserScore: null,
      durationSec: null
    };
  }
  if (wt === 'F' || wt === 'FALL' || wt === 'PIN') {
    return {
      method: 'FALL',
      scoreDetail: timeStr ? `FALL ${timeStr}` : 'FALL',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (wt === 'TF' || wt === 'TECH' || wt === 'TF-1.5') {
    const label = [scorePart, timeStr].filter(Boolean).join(' ');
    return {
      method: 'TF',
      scoreDetail: label ? `TF ${label}` : 'TF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (wt === 'MD' || wt === 'MAJ') {
    return {
      method: 'MD',
      scoreDetail: scorePart ? `MD ${scorePart}` : 'MD',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (wt === 'DEC' || wt === 'D') {
    return {
      method: 'DEC',
      scoreDetail: scorePart ? `DEC ${scorePart}${otSuffix}` : `DEC${otSuffix}`,
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (wt === 'M FOR' || wt === 'MFOR' || wt === 'MFF') {
    return { method: 'M-FOR', scoreDetail: 'M FOR', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (wt === 'FOR' || wt === 'FF') {
    return { method: 'FOR', scoreDetail: 'FOR', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (wt === 'DEF' || wt === 'INJ') {
    return {
      method: 'DEF',
      scoreDetail: timeStr ? `DEF ${timeStr}` : 'DEF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (wt === 'DQ') {
    return { method: 'DQ', scoreDetail: 'DQ', winnerScore: null, loserScore: null, durationSec: null };
  }

  return {
    method: wt || 'DEC',
    scoreDetail: [wt, resText].filter(Boolean).join(' ') || 'DEC',
    winnerScore: wPts,
    loserScore: lPts,
    durationSec
  };
}

function parseFloWrestlingTournamentCsv(rawText, { targetSchool = 'Gettysburg', allRoster = [] }) {
  const rows = parseDelimitedRows(rawText);
  if (rows.length < 2) {
    return { error: 'CSV appears empty or missing data rows.' };
  }

  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const lower = rows[i].map((h) => h.toLowerCase().trim());
    const hasWeight = lower.some((h) => h === 'weight' || h === 'weight class' || h === 'wt');
    const hasWrestlers =
      (lower.some((h) => h.includes('winning wrestler')) &&
        lower.some((h) => h.includes('losing wrestler'))) ||
      (lower.some((h) => h === 'wrestler 1') && lower.some((h) => h === 'wrestler 2'));
    if (hasWeight && hasWrestlers) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    const previewHeaders = (rows[0] || []).filter(Boolean).join(' | ');
    return {
      error: `CSV headers must include Weight, Winning Wrestler, Result, and Losing Wrestler. Detected headers: [${previewHeaders}]`
    };
  }

  const headers = rows[headerIdx].map((h) => h.toLowerCase().trim());
  const colIdx = {
    date: headers.findIndex((h) => h === 'date'),
    weight: headers.findIndex((h) => h === 'weight' || h === 'weight class' || h === 'wt'),
    round: headers.findIndex((h) => h === 'round' || h === 'round name' || h === 'bout round'),
    winWrestler: headers.findIndex((h) => h === 'winning wrestler' || h === 'winner'),
    winTeam: headers.findIndex((h) => h === 'winning team' || h === 'winner team'),
    result: headers.findIndex((h) => h === 'result'),
    winType: headers.findIndex((h) => h === 'win type' || h === 'method'),
    loseWrestler: headers.findIndex((h) => h === 'losing wrestler' || h === 'loser'),
    loseTeam: headers.findIndex((h) => h === 'losing team' || h === 'loser team')
  };

  if (colIdx.weight === -1 || colIdx.winWrestler === -1 || colIdx.loseWrestler === -1) {
    return {
      error: `Missing required FloWrestling columns. Detected: [${rows[headerIdx].join(' | ')}]`
    };
  }

  const schoolSet = new Set();
  const dataRows = rows.slice(headerIdx + 1);

  for (const r of dataRows) {
    const wt1 = colIdx.winTeam !== -1 ? (r[colIdx.winTeam] || '').trim() : '';
    const wt2 = colIdx.loseTeam !== -1 ? (r[colIdx.loseTeam] || '').trim() : '';
    if (wt1) schoolSet.add(wt1);
    if (wt2) schoolSet.add(wt2);
  }

  const targetNorm = targetSchool.trim().toLowerCase();
  const matchedBouts = [];
  const seenHeadToHeadKeys = new Set();

  dataRows.forEach((r, idx) => {
    const weight = normalizeWeightValue(r[colIdx.weight]);
    const round = colIdx.round !== -1 ? (r[colIdx.round] || '').trim() : '';
    const winName = (r[colIdx.winWrestler] || '').trim();
    const winTeam = colIdx.winTeam !== -1 ? (r[colIdx.winTeam] || '').trim() : '';
    const loseName = (r[colIdx.loseWrestler] || '').trim();
    const loseTeam = colIdx.loseTeam !== -1 ? (r[colIdx.loseTeam] || '').trim() : '';
    const rawResult = colIdx.result !== -1 ? (r[colIdx.result] || '').trim() : '';
    const rawWinType = colIdx.winType !== -1 ? (r[colIdx.winType] || '').trim() : '';

    const winMatches = targetNorm && winTeam.toLowerCase().includes(targetNorm);
    const loseMatches = targetNorm && loseTeam.toLowerCase().includes(targetNorm);
    if (!winMatches && !loseMatches) return;

    const parsedOutcome = parseFloScoreAndTime(rawResult, rawWinType);
    const winIdentity = winMatches ? resolveAthleteIdentity(winName, allRoster) : null;
    const loseIdentity = loseMatches ? resolveAthleteIdentity(loseName, allRoster) : null;
    const winCanonicalName = winIdentity?.athlete?.name || winName;
    const loseCanonicalName = loseIdentity?.athlete?.name || loseName;
    const winAthleteId = winIdentity?.athlete?.id || slugifyId('wrestler', winCanonicalName);
    const loseAthleteId = loseIdentity?.athlete?.id || slugifyId('wrestler', loseCanonicalName);

    if (winMatches && loseMatches) {
      const h2hKey = `${weight}__${normalizePersonKey(round)}__${winAthleteId}__${loseAthleteId}__${parsedOutcome.scoreDetail.toLowerCase()}`;
      if (seenHeadToHeadKeys.has(h2hKey)) return;
      seenHeadToHeadKeys.add(h2hKey);
    }

    const buildSideBout = (isWinnerSide) => {
      const ourName = isWinnerSide ? winName : loseName;
      const oppName = isWinnerSide ? loseCanonicalName || loseName || 'Bye' : winCanonicalName || winName;
      const oppSchool = isWinnerSide ? loseTeam : winTeam;
      const outcome =
        parsedOutcome.method === 'BYE' ? 'BYE' : isWinnerSide ? 'W' : 'L';

      const identity = isWinnerSide ? winIdentity : loseIdentity;
      const canonicalName = isWinnerSide ? winCanonicalName : loseCanonicalName;
      const athleteId = isWinnerSide ? winAthleteId : loseAthleteId;

      matchedBouts.push({
        csvRowIndex: idx + headerIdx + 2,
        weight,
        round,
        roundOrder: getRoundSortOrder(round),
        athleteId,
        wrestlerName: canonicalName,
        rawWrestlerName: ourName,
        identityStatus: identity.matchType,
        opponentName: oppName,
        opponentSchool: oppSchool,
        result: outcome,
        method: parsedOutcome.method,
        scoreDetail: parsedOutcome.scoreDetail,
        winnerScore: parsedOutcome.winnerScore,
        loserScore: parsedOutcome.loserScore,
        durationSec: parsedOutcome.durationSec,
        isExhibition: false,
        td: 0,
        rv: 0,
        esc: 0,
        nf: 0
      });
    };

    if (winMatches) buildSideBout(true);
    if (loseMatches && parsedOutcome.method !== 'BYE') buildSideBout(false);
  });

  const boxMap = new Map();
  for (const b of matchedBouts) {
    const key = `${b.weight}__${b.athleteId}`;
    if (!boxMap.has(key)) {
      boxMap.set(key, {
        weight: b.weight,
        athleteId: b.athleteId,
        wrestlerName: b.wrestlerName,
        identityStatus: b.identityStatus,
        bouts: [],
        wins: 0,
        losses: 0,
        placeFinish: ''
      });
    }
    const box = boxMap.get(key);
    box.bouts.push(b);
    if (b.result === 'W') box.wins++;
    if (b.result === 'L') box.losses++;
    const place = inferPlacementFromRound(b.round, b.result);
    if (place) box.placeFinish = place;
  }

  const wrestlerBoxes = Array.from(boxMap.values())
    .map((box) => {
      box.bouts.sort((a, b) => a.roundOrder - b.roundOrder || a.csvRowIndex - b.csvRowIndex);
      let unlabelledSeq = 0;
      box.bouts.forEach((b) => {
        if (!b.round) {
          unlabelledSeq++;
          b.round = `Round ${unlabelledSeq}`;
          b.roundOrder = unlabelledSeq * 10;
        }
      });
      return box;
    })
    .sort(
      (a, b) =>
        Number(a.weight) - Number(b.weight) || a.wrestlerName.localeCompare(b.wrestlerName)
    );

  return {
    schools: Array.from(schoolSet).sort(),
    totalCsvRows: dataRows.length,
    bouts: matchedBouts,
    wrestlerBoxes
  };
}

// ============================================================================
// 2A-2. TRACKWRESTLING TOURNAMENT TEAM SUMMARY TEXT PARSER
// ============================================================================
function parseTrackSummaryOutcomeParen(rawParen) {
  const s = String(rawParen || '').trim();
  const timeMatch = s.match(/(\d{1,2}:\d{2})/);
  const timeStr = timeMatch ? timeMatch[1] : '';
  const durationSec = timeStr ? parseTimeToSec(timeStr) : null;
  const scoreMatch = s.match(/(\d+\s*-\s*\d+)/);
  const scorePart = scoreMatch ? scoreMatch[1].replace(/\s+/g, '') : '';
  const [wPts, lPts] = scorePart ? scorePart.split('-').map(Number) : [null, null];
  const otMatch = s.match(/\b(SV-\d+|SV|TB-\d+|TB|UTB|CRIT)\b/i);
  const otSuffix = otMatch ? ` ${otMatch[1].toUpperCase()}` : '';

  if (/^bye$/i.test(s)) {
    return { method: 'BYE', scoreDetail: 'Bye', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (/^(Fall|F|Pin)\b/i.test(s)) {
    return {
      method: 'FALL',
      scoreDetail: timeStr ? `FALL ${timeStr}` : 'FALL',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (/^(TF|Tech)\b/i.test(s)) {
    const label = [scorePart, timeStr].filter(Boolean).join(' ');
    return {
      method: 'TF',
      scoreDetail: label ? `TF ${label}` : 'TF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (/^(MD|Maj)\b/i.test(s)) {
    return {
      method: 'MD',
      scoreDetail: scorePart ? `MD ${scorePart}` : 'MD',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (/^Dec\b/i.test(s)) {
    return {
      method: 'DEC',
      scoreDetail: scorePart ? `DEC ${scorePart}${otSuffix}` : `DEC${otSuffix}`,
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (/^(M\.?\s*For|MFF)\b/i.test(s)) {
    return { method: 'M-FOR', scoreDetail: 'M FOR', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (/^(For\.?|FF)\b/i.test(s)) {
    return { method: 'FOR', scoreDetail: 'FOR', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (/^(Inj\.?|Def\.?)\b/i.test(s)) {
    return {
      method: 'DEF',
      scoreDetail: timeStr ? `DEF ${timeStr}` : 'DEF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (/^DQ\b/i.test(s)) {
    return { method: 'DQ', scoreDetail: 'DQ', winnerScore: null, loserScore: null, durationSec: null };
  }
  return { method: 'DEC', scoreDetail: s || 'DEC', winnerScore: wPts, loserScore: lPts, durationSec };
}

function parseTrackWrestlingTournamentSummary(rawText, { targetSchool = 'Gettysburg', allRoster = [] }) {
  const lines = String(rawText || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) {
    return { error: 'Pasted TrackWrestling Team Results text is empty.' };
  }

  let detectedTeam = targetSchool.trim() || 'Gettysburg';
  const teamHeaderIdx = lines.findIndex((l) => /^team\s*:?$/i.test(l));
  if (teamHeaderIdx !== -1 && lines[teamHeaderIdx + 1]) {
    const candidateTeam = lines[teamHeaderIdx + 1];
    if (!/^(weight|summary|stats|tw event)$/i.test(candidateTeam)) {
      detectedTeam = candidateTeam;
    }
  } else {
    const inlineTeamLine = lines.find((l) => /^team\s*:\s*\S+/i.test(l));
    if (inlineTeamLine) {
      detectedTeam = inlineTeamLine.replace(/^team\s*:\s*/i, '').trim();
    }
  }

  const targetNorm = detectedTeam.toLowerCase();
  const schoolSet = new Set([detectedTeam]);
  const matchedBouts = [];
  const seenHeadToHeadKeys = new Set();
  let currentWeight = '';
  let summaryLinesScanned = 0;

  const wtRegexExact = new RegExp(`^${WEIGHT_REGEX_STR}(?:\\s*lbs?)?$`, 'i');
  const wtRegexInline = new RegExp(`^${WEIGHT_REGEX_STR}\\s+(.+\\s+(?:over|def\\.?)\\s+.+)$`, 'i');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const wtMatch = line.match(wtRegexExact);
    if (wtMatch) {
      currentWeight = line.replace(/[^0-9]/g, '');
      continue;
    }

    const inlineWtMatch = line.match(wtRegexInline);
    const activeWt = inlineWtMatch ? line.match(/^\d+/)[0] : currentWeight;
    const summaryText = inlineWtMatch ? inlineWtMatch[1].trim() : line;

    const boutMatch = summaryText.match(
      /^(?:(.+?)\s+-\s+)?(.+?)\s+\(([^()]+)\)\s+(?:over|def\.?)\s+(.+?)\s+\(([^()]+)\)\s+\(([^()]+)\)$/i
    );
    const byeMatch = !boutMatch
      ? summaryText.match(/^(?:(.+?)\s+-\s+)?(.+?)\s+\(([^()]+)\)\s+received a bye$/i)
      : null;

    if (!boutMatch && !byeMatch) continue;
    summaryLinesScanned++;

    const weight = activeWt || '103';

    if (byeMatch) {
      const round = (byeMatch[1] || '').trim();
      const wName = (byeMatch[2] || '').trim();
      const wTeam = (byeMatch[3] || '').trim();
      if (wTeam) schoolSet.add(wTeam);
      if (!wTeam.toLowerCase().includes(targetNorm)) continue;

      const identity = resolveAthleteIdentity(wName, allRoster);
      const canonicalName = identity.athlete?.name || wName;
      const athleteId = identity.athlete?.id || slugifyId('wrestler', canonicalName);

      matchedBouts.push({
        csvRowIndex: i + 1,
        weight,
        round,
        roundOrder: getRoundSortOrder(round),
        athleteId,
        wrestlerName: canonicalName,
        rawWrestlerName: wName,
        identityStatus: identity.matchType,
        opponentName: 'Bye',
        opponentSchool: '',
        result: 'BYE',
        method: 'BYE',
        scoreDetail: 'Bye',
        winnerScore: null,
        loserScore: null,
        durationSec: null,
        isExhibition: false,
        td: 0,
        rv: 0,
        esc: 0,
        nf: 0
      });
      continue;
    }

    const round = (boutMatch[1] || '').trim();
    const winName = (boutMatch[2] || '').trim();
    const winTeam = (boutMatch[3] || '').trim();
    const loseName = (boutMatch[4] || '').trim();
    const loseTeam = (boutMatch[5] || '').trim();
    const rawOutcome = (boutMatch[6] || '').trim();

    if (winTeam) schoolSet.add(winTeam);
    if (loseTeam) schoolSet.add(loseTeam);

    const winMatches = winTeam.toLowerCase().includes(targetNorm);
    const loseMatches = loseTeam.toLowerCase().includes(targetNorm);
    if (!winMatches && !loseMatches) continue;

    const parsedOutcome = parseTrackSummaryOutcomeParen(rawOutcome);
    const winIdentity = winMatches ? resolveAthleteIdentity(winName, allRoster) : null;
    const loseIdentity = loseMatches ? resolveAthleteIdentity(loseName, allRoster) : null;
    const winCanonicalName = winIdentity?.athlete?.name || winName;
    const loseCanonicalName = loseIdentity?.athlete?.name || loseName;
    const winAthleteId = winIdentity?.athlete?.id || slugifyId('wrestler', winCanonicalName);
    const loseAthleteId = loseIdentity?.athlete?.id || slugifyId('wrestler', loseCanonicalName);

    if (winMatches && loseMatches) {
      const h2hKey = `${weight}__${normalizePersonKey(round)}__${winAthleteId}__${loseAthleteId}__${parsedOutcome.scoreDetail.toLowerCase()}`;
      if (seenHeadToHeadKeys.has(h2hKey)) continue;
      seenHeadToHeadKeys.add(h2hKey);
    }

    const buildSummarySideBout = (isWinnerSide) => {
      const ourName = isWinnerSide ? winName : loseName;
      const oppName = isWinnerSide ? loseCanonicalName || loseName : winCanonicalName || winName;
      const oppSchool = isWinnerSide ? loseTeam : winTeam;
      const outcome = parsedOutcome.method === 'BYE' ? 'BYE' : isWinnerSide ? 'W' : 'L';

      const identity = isWinnerSide ? winIdentity : loseIdentity;
      const canonicalName = isWinnerSide ? winCanonicalName : loseCanonicalName;
      const athleteId = isWinnerSide ? winAthleteId : loseAthleteId;

      matchedBouts.push({
        csvRowIndex: i + 1,
        weight,
        round,
        roundOrder: getRoundSortOrder(round),
        athleteId,
        wrestlerName: canonicalName,
        rawWrestlerName: ourName,
        identityStatus: identity.matchType,
        opponentName: oppName,
        opponentSchool: oppSchool,
        result: outcome,
        method: parsedOutcome.method,
        scoreDetail: parsedOutcome.scoreDetail,
        winnerScore: parsedOutcome.winnerScore,
        loserScore: parsedOutcome.loserScore,
        durationSec: parsedOutcome.durationSec,
        isExhibition: false,
        td: 0,
        rv: 0,
        esc: 0,
        nf: 0
      });
    };

    if (winMatches) buildSummarySideBout(true);
    if (loseMatches && parsedOutcome.method !== 'BYE') buildSummarySideBout(false);
  }

  if (!summaryLinesScanned) {
    return {
      error:
        'Could not detect any TrackWrestling Team Results lines (e.g., "Champ. Round 1 - Callie Hess (Gettysburg) over Opponent (School) (TF 10-0 2:14)").'
    };
  }

  const boxMap = new Map();
  for (const b of matchedBouts) {
    const key = `${b.weight}__${b.athleteId}`;
    if (!boxMap.has(key)) {
      boxMap.set(key, {
        weight: b.weight,
        athleteId: b.athleteId,
        wrestlerName: b.wrestlerName,
        identityStatus: b.identityStatus,
        bouts: [],
        wins: 0,
        losses: 0,
        placeFinish: ''
      });
    }
    const box = boxMap.get(key);
    box.bouts.push(b);
    if (b.result === 'W') box.wins++;
    if (b.result === 'L') box.losses++;
    const place = inferPlacementFromRound(b.round, b.result);
    if (place) box.placeFinish = place;
  }

  const wrestlerBoxes = Array.from(boxMap.values())
    .map((box) => {
      box.bouts.sort((a, b) => a.roundOrder - b.roundOrder || a.csvRowIndex - b.csvRowIndex);
      let unlabelledSeq = 0;
      box.bouts.forEach((b) => {
        if (!b.round) {
          unlabelledSeq++;
          b.round = `Round ${unlabelledSeq}`;
          b.roundOrder = unlabelledSeq * 10;
        }
      });
      return box;
    })
    .sort(
      (a, b) =>
        Number(a.weight) - Number(b.weight) || a.wrestlerName.localeCompare(b.wrestlerName)
    );

  return {
    schools: Array.from(schoolSet).sort(),
    totalCsvRows: summaryLinesScanned,
    bouts: matchedBouts,
    wrestlerBoxes
  };
}

// ============================================================================
// 2B. TRACKWRESTLING DUAL PRINT SCORE SHEET PARSER (WOMEN'S 2-PERIOD FREESTYLE)
// ============================================================================
function extractScoringTelemetry(lines) {
  let td = 0; // 2-pt takedowns (Td2 / T2)
  let rv = 0; // 1-pt reversals (R1)
  let esc = 0; // 1-pt stepouts / escapes (E1 / SO1 / St1)
  let nf = 0; // 4-pt & 5-pt feet-to-back / exposure throws (N4 / N5 / F4 / F5)
  for (const line of lines) {
    const tokens = line.trim().split(/\s+/);
    for (const tok of tokens) {
      if (/^(Td\d+|T2)$/i.test(tok)) td++;
      else if (/^R\d+$/i.test(tok)) rv++;
      else if (/^(E\d+|SO\d+|St\d+)$/i.test(tok)) esc++;
      else if (/^(N\d+|F4|F5)$/i.test(tok)) nf++;
    }
  }
  return { td, rv, esc, nf };
}

function parsePeriodByPeriodSequence(scoringLines, gettIsTop) {
  // Women's NCAA freestyle uses two 3-minute periods (Period 1 & Period 2)
  const periods = [
    { period: 1, us: [], opp: [] },
    { period: 2, us: [], opp: [] }
  ];
  let currentPeriod = 1;
  let periodHasActions = false;

  for (const rawLine of scoringLines) {
    if (!rawLine || !rawLine.trim()) continue;

    const hasLeadingIndent = /^\s+/.test(rawLine);
    const segments = rawLine.includes('\t')
      ? rawLine.split('\t')
      : rawLine.trim().split(/\s{2,}/);

    const leftTokens = [];
    const rightTokens = [];

    if (rawLine.includes('\t')) {
      (segments[0] || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .forEach((t) => leftTokens.push(t));
      segments
        .slice(1)
        .join(' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .forEach((t) => rightTokens.push(t));
    } else if (segments.length === 1) {
      const toks = segments[0].trim().split(/\s+/).filter(Boolean);
      if (hasLeadingIndent) rightTokens.push(...toks);
      else leftTokens.push(...toks);
    } else {
      segments.forEach((seg, idx) => {
        const toks = seg.trim().split(/\s+/).filter(Boolean);
        const isLeft = idx % 2 === 0 && !hasLeadingIndent;
        if (isLeft) leftTokens.push(...toks);
        else rightTokens.push(...toks);
      });
    }

    const allLineTokens = [...leftTokens, ...rightTokens];
    const isPeriodBreak = allLineTokens.some((t) => /^(P2|Per\.?\s*2|Bot|Top|Neu|Def)$/i.test(t));
    if (isPeriodBreak && periodHasActions && currentPeriod < 2) {
      currentPeriod++;
      periodHasActions = false;
    }

    const usTokens = gettIsTop ? leftTokens : rightTokens;
    const oppTokens = gettIsTop ? rightTokens : leftTokens;

    if (usTokens.length || oppTokens.length) {
      periods[currentPeriod - 1].us.push(...usTokens);
      periods[currentPeriod - 1].opp.push(...oppTokens);
      if (allLineTokens.some((t) => /^(Td\d+|T2|R\d+|E\d+|SO\d+|N\d+|F4|F5|P\d+|SW|Ca)$/i.test(t))) {
        periodHasActions = true;
      }
    }
  }

  return periods;
}

function parseTrackDualResultLine(resLine) {
  const s = String(resLine || '').trim();
  const timeMatch = s.match(/(\d{1,2}:\d{2})/);
  const timeStr = timeMatch ? timeMatch[1] : '';
  const durationSec = timeStr ? parseTimeToSec(timeStr) : null;
  const scoreMatch = s.match(/(\d+\s*-\s*\d+)/);
  const scorePart = scoreMatch ? scoreMatch[1].replace(/\s+/g, '') : '';
  const [wPts, lPts] = scorePart ? scorePart.split('-').map(Number) : [null, null];

  if (/^For\.?$/i.test(s)) {
    return { method: 'FOR', scoreDetail: 'FOR', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (/^(Fall|F|Pin)\b/i.test(s)) {
    return {
      method: 'FALL',
      scoreDetail: timeStr ? `FALL ${timeStr}` : 'FALL',
      winnerScore: null,
      loserScore: null,
      durationSec
    };
  }
  if (/^TF\b/i.test(s)) {
    const label = [scorePart, timeStr].filter(Boolean).join(' ');
    return {
      method: 'TF',
      scoreDetail: label ? `TF ${label}` : 'TF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (/^MD\b/i.test(s)) {
    return {
      method: 'MD',
      scoreDetail: scorePart ? `MD ${scorePart}` : 'MD',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (/^Dec\b/i.test(s)) {
    return {
      method: 'DEC',
      scoreDetail: scorePart ? `DEC ${scorePart}` : 'DEC',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (/^(SV-\d+|SV|TB-\d+|TB|UTB|CRIT)\b/i.test(s)) {
    const otCode = s.match(/^(SV-\d+|SV|TB-\d+|TB|UTB|CRIT)/i)[1].toUpperCase();
    return {
      method: 'DEC',
      scoreDetail: scorePart ? `DEC ${scorePart} ${otCode}` : `DEC ${otCode}`,
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (/^Inj\.?\b/i.test(s)) {
    return {
      method: 'INJ',
      scoreDetail: timeStr ? `INJ ${timeStr}` : 'INJ',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (/^Def\.?\b/i.test(s)) {
    return {
      method: 'DEF',
      scoreDetail: timeStr ? `DEF ${timeStr}` : 'DEF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (/^DQ\b/i.test(s)) {
    return { method: 'DQ', scoreDetail: 'DQ', winnerScore: null, loserScore: null, durationSec: null };
  }
  return { method: 'DEC', scoreDetail: s, winnerScore: wPts, loserScore: lPts, durationSec };
}

function parseTrackDualScoreSheet(rawText, { allRoster = [], gettysburgSide = 'auto' }) {
  const rawLines = String(rawText || '')
    .replace(/\r/g, '')
    .split('\n');

  let topTeamCode = 'GETT';
  let botTeamCode = 'OPP';
  const resultHeaderIdx = rawLines.findIndex((l) => l.trim().toLowerCase() === 'result');
  if (resultHeaderIdx !== -1) {
    const afterResult = rawLines
      .slice(resultHeaderIdx + 1)
      .map((l) => l.trim())
      .filter(Boolean);
    if (
      afterResult.length >= 2 &&
      /^[A-Z]{2,6}$/.test(afterResult[0]) &&
      /^[A-Z]{2,6}$/.test(afterResult[1])
    ) {
      topTeamCode = afterResult[0];
      botTeamCode = afterResult[1];
    }
  }

  const wtBlockRegex = new RegExp(`^(\\*?)${WEIGHT_REGEX_STR}$`);
  const weightHeaders = [];
  rawLines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (wtBlockRegex.test(trimmed)) {
      weightHeaders.push({
        lineIdx: idx,
        isExhibition: trimmed.startsWith('*'),
        weight: trimmed.replace(/[^0-9]/g, '')
      });
    }
  });

  if (!weightHeaders.length) {
    return {
      error:
        'Could not find any women\'s weight class headers (103–207 or *110/*131) in the pasted TrackWrestling Dual Score Sheet.'
    };
  }

  let gettIsTop = true;
  if (gettysburgSide === 'left') gettIsTop = true;
  else if (gettysburgSide === 'right') gettIsTop = false;
  else if (botTeamCode === 'GETT' || botTeamCode === 'GC') gettIsTop = false;
  else if (topTeamCode === 'GETT' || topTeamCode === 'GC') gettIsTop = true;

  const parsedBouts = [];
  let totalUs = 0;
  let totalOpp = 0;

  weightHeaders.forEach((wh, bIdx) => {
    const startIdx = wh.lineIdx + 1;
    let endIdx =
      bIdx + 1 < weightHeaders.length ? weightHeaders[bIdx + 1].lineIdx : rawLines.length;

    for (let k = startIdx; k < endIdx; k++) {
      if (/^team score\s*:?$/i.test(rawLines[k].trim())) {
        endIdx = k;
        break;
      }
    }

    const blockLines = rawLines.slice(startIdx, endIdx);
    let cursor = blockLines.length - 1;
    while (cursor >= 0 && !blockLines[cursor].trim()) cursor--;
    const botPts = cursor >= 0 && /^\d+$/.test(blockLines[cursor].trim()) ? Number(blockLines[cursor].trim()) : 0;
    cursor--;
    while (cursor >= 0 && !blockLines[cursor].trim()) cursor--;
    const topPts = cursor >= 0 && /^\d+$/.test(blockLines[cursor].trim()) ? Number(blockLines[cursor].trim()) : 0;
    cursor--;
    while (cursor >= 0 && !blockLines[cursor].trim()) cursor--;
    const resultRaw = cursor >= 0 ? blockLines[cursor].trim() : '';

    const bodyLines = blockLines.slice(0, Math.max(0, cursor));
    const parsedRes = parseTrackDualResultLine(resultRaw);

    let topName = '';
    let botName = '';
    let scoringLines = [];

    if (parsedRes.method === 'FOR') {
      const nonEmpty = bodyLines.map((l) => l.trim()).filter(Boolean);
      const presentWrestler = nonEmpty[0] || 'Unknown';
      if (topPts > botPts) {
        topName = presentWrestler;
        botName = 'Forfeit';
      } else if (botPts > topPts) {
        topName = 'Forfeit';
        botName = presentWrestler;
      } else {
        topName = presentWrestler;
        botName = 'Forfeit';
      }
    } else {
      const nonEmpty = bodyLines.map((l) => l.trim()).filter(Boolean);
      topName = nonEmpty[0] || 'Unknown';
      botName = nonEmpty[1] || 'Unknown';
      scoringLines = bodyLines.slice(2);
    }

    const ourName = gettIsTop ? topName : botName;
    const oppName = gettIsTop ? botName : topName;
    const ourTeamPts = gettIsTop ? topPts : botPts;
    const oppTeamPts = gettIsTop ? botPts : topPts;

    let outcome = 'W';
    if (ourTeamPts > oppTeamPts) outcome = 'W';
    else if (oppTeamPts > ourTeamPts) outcome = 'L';
    else {
      const topId = resolveAthleteIdentity(topName, allRoster);
      const botId = resolveAthleteIdentity(botName, allRoster);
      if (gettIsTop && botId.matchType !== 'new' && topId.matchType === 'new') {
        outcome = 'L';
      } else if (!gettIsTop && topId.matchType !== 'new' && botId.matchType === 'new') {
        outcome = 'L';
      } else {
        outcome = gettIsTop ? 'W' : 'L';
      }
    }

    if (!wh.isExhibition) {
      totalUs += ourTeamPts;
      totalOpp += oppTeamPts;
    }

    const colTelemetry = extractDualColumnTelemetry(scoringLines);
    const ourTelemetry = gettIsTop ? colTelemetry.top : colTelemetry.bot;
    const periodLog = parsePeriodByPeriodSequence(scoringLines, gettIsTop);
    const identity = resolveAthleteIdentity(ourName, allRoster);
    const canonicalName = identity.athlete?.name || ourName;
    const athleteId = identity.athlete?.id || slugifyId('wrestler', canonicalName);

    parsedBouts.push({
      boutOrder: bIdx + 1,
      weight: wh.weight,
      isExhibition: wh.isExhibition,
      round: wh.isExhibition ? 'Extra Match (Exh.)' : 'Dual',
      roundOrder: bIdx + 1,
      athleteId,
      wrestlerName: canonicalName,
      rawWrestlerName: ourName,
      identityStatus: identity.matchType,
      opponentName: oppName,
      opponentSchool: gettIsTop ? botTeamCode : topTeamCode,
      result: outcome,
      method: parsedRes.method,
      scoreDetail: parsedRes.scoreDetail,
      winnerScore: parsedRes.winnerScore,
      loserScore: parsedRes.loserScore,
      durationSec: parsedRes.durationSec,
      teamPtsFor: wh.isExhibition ? 0 : ourTeamPts,
      teamPtsAgainst: wh.isExhibition ? 0 : oppTeamPts,
      td: ourTelemetry.td,
      rv: ourTelemetry.rv,
      esc: ourTelemetry.esc,
      nf: ourTelemetry.nf,
      periodLog
    });
  });

  let deductionUs = 0;
  let deductionOpp = 0;
  let deductionNote = '';
  const teamScoreIdx = rawLines.findIndex((l) => /^team score\s*:?$/i.test(l.trim()));
  if (teamScoreIdx !== -1) {
    const trailingNums = rawLines
      .slice(teamScoreIdx + 1)
      .map((l) => l.trim())
      .filter((t) => /^-?\d+$/.test(t))
      .map(Number);
    if (trailingNums.length >= 2) {
      const sheetTopFinal = trailingNums[0];
      const sheetBotFinal = trailingNums[1];
      const sheetUsFinal = gettIsTop ? sheetTopFinal : sheetBotFinal;
      const sheetOppFinal = gettIsTop ? sheetBotFinal : sheetTopFinal;
      if (sheetUsFinal < totalUs) {
        deductionUs = totalUs - sheetUsFinal;
        totalUs = sheetUsFinal;
      }
      if (sheetOppFinal < totalOpp) {
        deductionOpp = totalOpp - sheetOppFinal;
        totalOpp = sheetOppFinal;
      }
      if (deductionUs > 0 || deductionOpp > 0) {
        const noteLine = rawLines
          .slice(teamScoreIdx + 1)
          .map((l) => l.trim())
          .find((t) => t && !/^-?\d+$/.test(t));
        deductionNote = noteLine || 'Unsportsmanlike conduct';
      }
    }
  }

  return {
    bouts: parsedBouts,
    standardCount: parsedBouts.filter((b) => !b.isExhibition).length,
    exhibitionCount: parsedBouts.filter((b) => b.isExhibition).length,
    teamScoreUs: totalUs,
    teamScoreOpp: totalOpp,
    teamDeductionUs: deductionUs,
    teamDeductionOpp: deductionOpp,
    teamDeductionNote: deductionNote,
    opponentCode: gettIsTop ? botTeamCode : topTeamCode
  };
}

// ============================================================================
// 2B-2. PLAIN-TEXT / SIDEARM DUAL BOX SCORE PARSER (NCAA WOMEN'S CLASSIFICATION PTS)
// ============================================================================
// NCAA Women's Dual Classification Points (Rule 3.21):
//   5-0: Fall, Forfeit, Medical Forfeit, Injury Default, DQ
//   4-1: Technical Fall (10-pt margin) when loser scored >= 1 technical point
//   4-0: Technical Fall (10-pt margin) when loser scored 0 technical points
//   3-1: Decision when loser scored >= 1 technical point
//   3-0: Decision when loser scored 0 technical points
function getWomensDualClassificationPoints(method, loserScore = null) {
  const m = String(method || '').toUpperCase();
  if (['FALL', 'F', 'PIN', 'FOR', 'M-FOR', 'DEF', 'INJ', 'DQ'].includes(m)) {
    return { winPts: 5, losePts: 0 };
  }
  const loserScored = loserScore != null && Number(loserScore) > 0 ? 1 : 0;
  if (m === 'TF') {
    return { winPts: 4, losePts: loserScored };
  }
  return { winPts: 3, losePts: loserScored };
}

function evaluateWomensNcaaDualTiebreaker(
  varsityBouts,
  oppLabel = 'Opponent',
  { dedUs = 0, dedOpp = 0 } = {}
) {
  const bouts = (varsityBouts || [])
    .filter((b) => !b.isExhibition)
    .slice()
    .sort((a, b) => (a.boutOrder || 0) - (b.boutOrder || 0));

  if (!bouts.length) {
    return {
      winner: 'us',
      criterionCode: '3.21.a',
      criterionLabel: 'criterion 3.21.a (Greater number of victories)',
      detail: '0-0'
    };
  }

  // 3.21.a: Greater number of victories
  const usWins = bouts.filter((b) => b.result === 'W').length;
  const oppWins = bouts.filter((b) => b.result === 'L').length;
  if (usWins !== oppWins) {
