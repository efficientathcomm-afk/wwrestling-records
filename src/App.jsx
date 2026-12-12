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
    const usWon = usWins > oppWins;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.a',
      criterionLabel: 'criterion 3.21.a (Greater number of victories)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(usWins, oppWins)}-${Math.min(usWins, oppWins)})`
    };
  }

  // 3.21.b: Combined total number of falls, forfeits, defaults and disqualifications
  const fivePtMethods = new Set(['FALL', 'F', 'PIN', 'DEF', 'INJ', 'FOR', 'M-FOR', 'DQ']);
  const usFivePt = bouts.filter(
    (b) => b.result === 'W' && fivePtMethods.has(String(b.method || '').toUpperCase())
  ).length;
  const oppFivePt = bouts.filter(
    (b) => b.result === 'L' && fivePtMethods.has(String(b.method || '').toUpperCase())
  ).length;
  if (usFivePt !== oppFivePt) {
    const usWon = usFivePt > oppFivePt;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.b',
      criterionLabel: 'criterion 3.21.b (Combined falls, forfeits, defaults & DQs)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(usFivePt, oppFivePt)}-${Math.min(usFivePt, oppFivePt)})`
    };
  }

  // Criteria 3.21.c-g count ONLY decisions and technical falls
  const pointDecisionMethods = new Set(['DEC', 'MD', 'TF']);
  let totalUsPts = 0;
  let totalOppPts = 0;
  let totalUs5PtMoves = 0;
  let totalOpp5PtMoves = 0;
  let totalUs4PtMoves = 0;
  let totalOpp4PtMoves = 0;
  let totalUs2PtMoves = 0;
  let totalOpp2PtMoves = 0;
  let totalUs1PtMoves = 0;
  let totalOpp1PtMoves = 0;
  let dualFirst2PtSide = null;

  for (const b of bouts) {
    const m = String(b.method || '').toUpperCase();
    const isDecOrTf = pointDecisionMethods.has(m);

    if (isDecOrTf && b.winnerScore != null && b.loserScore != null) {
      if (b.result === 'W') {
        totalUsPts += Number(b.winnerScore) || 0;
        totalOppPts += Number(b.loserScore) || 0;
      } else {
        totalOppPts += Number(b.winnerScore) || 0;
        totalUsPts += Number(b.loserScore) || 0;
      }
    }

    let boutUs2Pt = isDecOrTf ? Number(b.td || 0) * 2 : 0;
    let loggedUs2Pt = 0;
    const periods = Array.isArray(b.periodLog) ? b.periodLog : [];

    for (const p of periods) {
      for (const tok of p.us || []) {
        if (/^(Td\d+|T2|N4|N5|F4|F5)$/i.test(tok) && !dualFirst2PtSide) {
          dualFirst2PtSide = 'us';
        }
        if (isDecOrTf) {
          if (/^(N5|F5)$/i.test(tok)) totalUs5PtMoves += 5;
          else if (/^(N4|F4)$/i.test(tok)) totalUs4PtMoves += 4;
          else if (/^(Td\d+|T2)$/i.test(tok)) loggedUs2Pt += 2;
          else if (/^(R1|E1|SO1|St1|P1)$/i.test(tok)) totalUs1PtMoves += 1;
        }
      }
      for (const tok of p.opp || []) {
        if (/^(Td\d+|T2|N4|N5|F4|F5)$/i.test(tok) && !dualFirst2PtSide) {
          dualFirst2PtSide = 'opp';
        }
        if (isDecOrTf) {
          if (/^(N5|F5)$/i.test(tok)) totalOpp5PtMoves += 5;
          else if (/^(N4|F4)$/i.test(tok)) totalOpp4PtMoves += 4;
          else if (/^(Td\d+|T2)$/i.test(tok)) totalOpp2PtMoves += 2;
          else if (/^(R1|E1|SO1|St1|P1)$/i.test(tok)) totalOpp1PtMoves += 1;
        }
      }
    }

    if (isDecOrTf) {
      if (loggedUs2Pt > boutUs2Pt) boutUs2Pt = loggedUs2Pt;
      totalUs2PtMoves += boutUs2Pt;
    }
  }

  // 3.21.c: Total match points scored only from decisions and technical falls
  if (totalUsPts !== totalOppPts) {
    const usWon = totalUsPts > totalOppPts;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.c',
      criterionLabel: 'criterion 3.21.c (Total match points from Dec & TF)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(totalUsPts, totalOppPts)}-${Math.min(totalUsPts, totalOppPts)})`
    };
  }

  // 3.21.d: Total points scored only from 5-point moves in decisions and technical falls
  if (totalUs5PtMoves !== totalOpp5PtMoves) {
    const usWon = totalUs5PtMoves > totalOpp5PtMoves;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.d',
      criterionLabel: 'criterion 3.21.d (Total points from 5-pt moves in Dec & TF)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(totalUs5PtMoves, totalOpp5PtMoves)}-${Math.min(totalUs5PtMoves, totalOpp5PtMoves)})`
    };
  }

  // 3.21.e: Total points scored only from 4-point moves in decisions and technical falls
  if (totalUs4PtMoves !== totalOpp4PtMoves) {
    const usWon = totalUs4PtMoves > totalOpp4PtMoves;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.e',
      criterionLabel: 'criterion 3.21.e (Total points from 4-pt moves in Dec & TF)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(totalUs4PtMoves, totalOpp4PtMoves)}-${Math.min(totalUs4PtMoves, totalOpp4PtMoves)})`
    };
  }

  // 3.21.f: Total points from 2-point moves in decisions and technical falls
  if (totalUs2PtMoves !== totalOpp2PtMoves) {
    const usWon = totalUs2PtMoves > totalOpp2PtMoves;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.f',
      criterionLabel: 'criterion 3.21.f (Total points from 2-pt moves in Dec & TF)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(totalUs2PtMoves, totalOpp2PtMoves)}-${Math.min(totalUs2PtMoves, totalOpp2PtMoves)})`
    };
  }

  // 3.21.g: Total points from 1-point moves in decisions and technical falls
  if (totalUs1PtMoves !== totalOpp1PtMoves) {
    const usWon = totalUs1PtMoves > totalOpp1PtMoves;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.g',
      criterionLabel: 'criterion 3.21.g (Total points from 1-pt moves in Dec & TF)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(totalUs1PtMoves, totalOpp1PtMoves)}-${Math.min(totalUs1PtMoves, totalOpp1PtMoves)})`
    };
  }

  // 3.21.h: Least number of unsportsmanlike conduct calls
  const usUnsportsmanlike = Number(dedUs || 0);
  const oppUnsportsmanlike = Number(dedOpp || 0);
  if (usUnsportsmanlike !== oppUnsportsmanlike) {
    const usWon = usUnsportsmanlike < oppUnsportsmanlike;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.h',
      criterionLabel: 'criterion 3.21.h (Least unsportsmanlike conduct calls)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.min(usUnsportsmanlike, oppUnsportsmanlike)}-${Math.max(usUnsportsmanlike, oppUnsportsmanlike)})`
    };
  }

  // 3.21.i: First move scoring two or more points in the dual meet
  const usWonFirst2Pt = dualFirst2PtSide !== 'opp';
  return {
    winner: usWonFirst2Pt ? 'us' : 'opp',
    criterionCode: '3.21.i',
    criterionLabel: 'criterion 3.21.i (First move scoring 2+ points in the dual meet)',
    detail: usWonFirst2Pt ? 'Gettysburg' : oppLabel
  };
}

function parsePlainTextDualBoxScore(rawText, { allRoster = [], opponentNameHint = '' }) {
  const lines = String(rawText || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) {
    return { error: 'Pasted Dual Box Score text is empty.' };
  }

  const parsedBouts = [];
  let totalUs = 0;
  let totalOpp = 0;
  let detectedOppCode = 'OPP';

  const isGettysburgSide = (name, code) => {
    const c = String(code || '').trim().toLowerCase();
    if (c === 'gc' || c === 'gett' || c === 'gettysburg') return true;
    if (c && c !== 'opp') return false;
    const id = resolveAthleteIdentity(name, allRoster);
    return id.matchType === 'exact';
  };

  const wtLineRegex = new RegExp(`^(\\*?)${WEIGHT_REGEX_STR}\\s*[:\\-–\\.]?\\s+(.+)$`);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/(?:\t|\s{2,})\d+\s+\d+\s*$/, '').trim();

    const wtMatch = line.match(wtLineRegex);
    if (!wtMatch) continue;

    const isExhibition = wtMatch[1] === '*';
    const weight = line.replace(/^\*?/, '').match(/^\d+/)[0];
    const rest = wtMatch[2].trim();

    const forSoloMatch = rest.match(
      /^(.+?)(?:\s*\(([^()]+)\))?\s+(?:wins?\s+by\s+forfeit|won\s+by\s+forfeit|forfeit)$/i
    );
    if (forSoloMatch) {
      const wName = forSoloMatch[1].trim();
      const wCode = (forSoloMatch[2] || '').trim();
      const usWon = isGettysburgSide(wName, wCode);
      const ourRaw = usWon ? wName : 'Forfeit';
      const oppRaw = usWon ? 'Forfeit' : wName;
      if (!usWon && wCode && wCode.toUpperCase() !== 'GC') {
        detectedOppCode = wCode.toUpperCase();
      }
      const identity = resolveAthleteIdentity(ourRaw, allRoster);
      const canonicalName = identity.athlete?.name || ourRaw;
      const athleteId = identity.athlete?.id || slugifyId('wrestler', canonicalName);
      const pts = isExhibition ? 0 : 5;
      if (!isExhibition) {
        if (usWon) totalUs += pts;
        else totalOpp += pts;
      }
      parsedBouts.push({
        boutOrder: parsedBouts.length + 1,
        weight,
        isExhibition,
        round: isExhibition ? 'Extra Match (Exh.)' : 'Dual',
        roundOrder: parsedBouts.length + 1,
        athleteId,
        wrestlerName: canonicalName,
        rawWrestlerName: ourRaw,
        identityStatus: identity.matchType,
        opponentName: oppRaw,
        opponentSchool: detectedOppCode,
        result: usWon ? 'W' : 'L',
        method: 'FOR',
        scoreDetail: 'FOR',
        winnerScore: null,
        loserScore: null,
        durationSec: null,
        teamPtsFor: usWon ? pts : 0,
        teamPtsAgainst: usWon ? 0 : pts,
        td: 0,
        rv: 0,
        esc: 0,
        nf: 0,
        periodLog: []
      });
      continue;
    }

    const verbRegex =
      /^(.+?)(?:\s*\(([^()]+)\))?\s+(pinned|fall|tech\.?\s*fall|tf|maj\.?\s*dec\.?|major\s+decision|md|dec\.?|decision|def\.?|over|inj\.?\s*def\.?|medical\s+forfeit|m\.?\s*for\.?|forfeit|for\.?|dq)\s+(.+?)(?:\s*\(([^()]+)\))?(?:(?:\s*[,;\-–]\s*|\s+\()([^()]+)\)?)?$/i;
    const m = rest.match(verbRegex);
    if (!m) continue;

    const winName = m[1].trim();
    const winCode = (m[2] || '').trim();
    const rawVerb = m[3].trim().toLowerCase();
    const loseName = m[4].trim();
    const loseCode = (m[5] || '').trim();
    const tailDetail = (m[6] || '').trim();

    let method = 'DEC';
    if (rawVerb.startsWith('pin') || rawVerb === 'fall') method = 'FALL';
    else if (rawVerb.startsWith('tech') || rawVerb === 'tf') method = 'TF';
    else if (rawVerb.startsWith('maj') || rawVerb === 'md') method = 'MD';
    else if (rawVerb.startsWith('inj')) method = 'INJ';
    else if (rawVerb.startsWith('m.') || rawVerb.startsWith('medical')) method = 'M-FOR';
    else if (rawVerb.startsWith('for')) method = 'FOR';
    else if (rawVerb === 'dq') method = 'DQ';
    else if (rawVerb === 'over' || rawVerb.startsWith('def')) {
      const parsedTail = parseTrackSummaryOutcomeParen(tailDetail);
      method = parsedTail.method;
    }

    const timeMatch = tailDetail.match(/(\d{1,2}:\d{2})/);
    const timeStr = timeMatch ? timeMatch[1] : '';
    const durationSec = timeStr ? parseTimeToSec(timeStr) : null;
    const scoreMatch = tailDetail.match(/(\d+\s*-\s*\d+)/);
    const scorePart = scoreMatch ? scoreMatch[1].replace(/\s+/g, '') : '';
    const [wPts, lPts] = scorePart ? scorePart.split('-').map(Number) : [null, null];
    const otMatch = tailDetail.match(/\b(SV-\d+|SV|TB-\d+|TB|UTB|CRIT)\b/i);
    const otSuffix = otMatch ? ` ${otMatch[1].toUpperCase()}` : '';

    let scoreDetail = method;
    if (method === 'FALL') scoreDetail = timeStr ? `FALL ${timeStr}` : 'FALL';
    else if (method === 'TF') {
      const lbl = [scorePart, timeStr].filter(Boolean).join(' ');
      scoreDetail = lbl ? `TF ${lbl}` : 'TF';
    } else if (method === 'MD') scoreDetail = scorePart ? `MD ${scorePart}` : 'MD';
    else if (method === 'DEC') scoreDetail = scorePart ? `DEC ${scorePart}${otSuffix}` : `DEC${otSuffix}`;
    else if (method === 'FOR') scoreDetail = 'FOR';
    else if (method === 'M-FOR') scoreDetail = 'M FOR';
    else if (method === 'INJ') scoreDetail = timeStr ? `INJ ${timeStr}` : 'INJ';

    const winIsUs = isGettysburgSide(winName, winCode);
    const loseIsUs = isGettysburgSide(loseName, loseCode);
    const usWon = winIsUs || !loseIsUs;

    const ourRaw = usWon ? winName : loseName;
    const oppRaw = usWon ? loseName : winName;
    const rawOppCode = usWon ? loseCode : winCode;
    if (rawOppCode && rawOppCode.toUpperCase() !== 'GC' && rawOppCode.toUpperCase() !== 'GETT') {
      detectedOppCode = rawOppCode.toUpperCase();
    } else if (opponentNameHint && detectedOppCode === 'OPP') {
      const cleanHint = opponentNameHint.replace(/^(vs\.?|at|@)\s+/i, '').trim();
      if (cleanHint) detectedOppCode = cleanHint.slice(0, 4).toUpperCase();
    }

    const identity = resolveAthleteIdentity(ourRaw, allRoster);
    const canonicalName = identity.athlete?.name || ourRaw;
    const athleteId = identity.athlete?.id || slugifyId('wrestler', canonicalName);
    const { winPts, losePts } = isExhibition
      ? { winPts: 0, losePts: 0 }
      : getWomensDualClassificationPoints(method, lPts);

    const ptsFor = usWon ? winPts : losePts;
    const ptsAgainst = usWon ? losePts : winPts;

    if (!isExhibition) {
      totalUs += ptsFor;
      totalOpp += ptsAgainst;
    }

    parsedBouts.push({
      boutOrder: parsedBouts.length + 1,
      weight,
      isExhibition,
      round: isExhibition ? 'Extra Match (Exh.)' : 'Dual',
      roundOrder: parsedBouts.length + 1,
      athleteId,
      wrestlerName: canonicalName,
      rawWrestlerName: ourRaw,
      identityStatus: identity.matchType,
      opponentName: oppRaw,
      opponentSchool: detectedOppCode,
      result: usWon ? 'W' : 'L',
      method,
      scoreDetail,
      winnerScore: wPts,
      loserScore: lPts,
      durationSec,
      teamPtsFor: ptsFor,
      teamPtsAgainst: ptsAgainst,
      td: 0,
      rv: 0,
      esc: 0,
      nf: 0,
      periodLog: []
    });
  }

  if (!parsedBouts.length) {
    return {
      error:
        'Could not parse any women\'s dual bouts. Paste either a TrackWrestling Print Score Sheet OR box score lines (e.g., "103: Callie Hess (GC) tech. fall Opponent (OPP), 10-0 (2:15)").'
    };
  }

  return {
    bouts: parsedBouts,
    standardCount: parsedBouts.filter((b) => !b.isExhibition).length,
    exhibitionCount: parsedBouts.filter((b) => b.isExhibition).length,
    teamScoreUs: totalUs,
    teamScoreOpp: totalOpp,
    teamDeductionUs: 0,
    teamDeductionOpp: 0,
    teamDeductionNote: '',
    opponentCode: detectedOppCode
  };
}

// ============================================================================
// 2C. TRACKWRESTLING TOURNAMENT PRINT SCORE SHEET ENRICHMENT PARSER
// ============================================================================
function extractDualColumnTelemetry(lines) {
  const top = { td: 0, rv: 0, esc: 0, nf: 0 };
  const bot = { td: 0, rv: 0, esc: 0, nf: 0 };

  for (const rawLine of lines) {
    if (!rawLine || !rawLine.trim()) continue;
    const segments = rawLine.split(/\t+|\s{2,}/);
    const hasLeadingIndent = /^\s+/.test(rawLine);

    segments.forEach((seg, idx) => {
      const target =
        segments.length === 1
          ? hasLeadingIndent
            ? bot
            : top
          : idx % 2 === 0 && !hasLeadingIndent
          ? top
          : bot;

      const tokens = seg.trim().split(/\s+/);
      for (const tok of tokens) {
        if (/^(Td\d+|T2)$/i.test(tok)) target.td++;
        else if (/^R\d+$/i.test(tok)) target.rv++;
        else if (/^(E\d+|SO\d+|St\d+)$/i.test(tok)) target.esc++;
        else if (/^(N\d+|F4|F5)$/i.test(tok)) target.nf++;
      }
    });
  }

  return { top, bot };
}

function parseTrackTournamentScoreSheet(rawText, { allRoster = [], existingEventBouts = [] }) {
  const rawLines = String(rawText || '')
    .replace(/\r/g, '')
    .split('\n');

  const wtHeaderRegex = new RegExp(`^${WEIGHT_REGEX_STR}$`);
  const weightHeaders = [];
  rawLines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (wtHeaderRegex.test(trimmed)) {
      weightHeaders.push({ lineIdx: idx, weight: trimmed });
    }
  });

  if (!weightHeaders.length) {
    return {
      error:
        'Could not find any women\'s weight class headers (103–207) in the pasted TrackWrestling Tournament Print Score Sheet.'
    };
  }

  const parsedEntries = [];

  weightHeaders.forEach((wh, bIdx) => {
    const startIdx = wh.lineIdx + 1;
    const endIdx =
      bIdx + 1 < weightHeaders.length ? weightHeaders[bIdx + 1].lineIdx : rawLines.length;
    const blockLines = rawLines.slice(startIdx, endIdx);

    let cursor = blockLines.length - 1;
    while (cursor >= 0 && !blockLines[cursor].trim()) cursor--;
    const resultRaw = cursor >= 0 ? blockLines[cursor].trim() : '';
    const bodyLines = blockLines.slice(0, Math.max(0, cursor));

    if (/^bye$/i.test(resultRaw) || /^nc$/i.test(resultRaw)) {
      return;
    }

    const nonEmpty = bodyLines.map((l) => l.trim()).filter(Boolean);
    if (nonEmpty.length < 2) return;

    const topName = nonEmpty[0];
    const botName = nonEmpty[1];
    const scoringLines = bodyLines.slice(2);

    const topId = resolveAthleteIdentity(topName, allRoster);
    const botId = resolveAthleteIdentity(botName, allRoster);

    const topNorm = normalizePersonKey(topName);
    const botNorm = normalizePersonKey(botName);
    const inEventTop =
      Boolean(topId.athlete) ||
      existingEventBouts.some((b) => normalizePersonKey(b.wrestlerName) === topNorm);
    const inEventBot =
      Boolean(botId.athlete) ||
      existingEventBouts.some((b) => normalizePersonKey(b.wrestlerName) === botNorm);

    if (!inEventTop && !inEventBot) return;

    const parsedRes = parseTrackDualResultLine(resultRaw);
    const colTelemetry = extractDualColumnTelemetry(scoringLines);
    const flatTelemetry = extractScoringTelemetry(scoringLines);

    const pushSideEntry = (side) => {
      const isTop = side === 'top';
      const ourRawName = isTop ? topName : botName;
      const oppRawName = isTop ? botName : topName;
      const identity = isTop ? topId : botId;
      const canonicalName = identity.athlete?.name || ourRawName;
      const athleteId = identity.athlete?.id || slugifyId('wrestler', canonicalName);

      const defaultOutcome = isTop ? 'W' : 'L';
      const sideStats = isTop ? colTelemetry.top : colTelemetry.bot;
      const totalActions = sideStats.td + sideStats.rv + sideStats.esc + sideStats.nf;

      parsedEntries.push({
        entryIndex: parsedEntries.length,
        weight: wh.weight,
        athleteId,
        wrestlerName: canonicalName,
        rawWrestlerName: ourRawName,
        opponentName: oppRawName,
        result: defaultOutcome,
        method: parsedRes.method,
        scoreDetail: parsedRes.scoreDetail,
        durationSec: parsedRes.durationSec,
        td: totalActions > 0 ? sideStats.td : defaultOutcome === 'W' ? flatTelemetry.td : 0,
        rv: totalActions > 0 ? sideStats.rv : defaultOutcome === 'W' ? flatTelemetry.rv : 0,
        esc: totalActions > 0 ? sideStats.esc : defaultOutcome === 'W' ? flatTelemetry.esc : 0,
        nf: totalActions > 0 ? sideStats.nf : defaultOutcome === 'W' ? flatTelemetry.nf : 0
      });
    };

    if (inEventTop) pushSideEntry('top');
    if (inEventBot) pushSideEntry('bot');
  });

  const usedBoutIds = new Set();
  const matchedPairs = parsedEntries.map((entry) => ({
    ...entry,
    matchedBout: null,
    matchConfidence: 'unmatched'
  }));

  function tryMatchPass(relaxedOutcome, allowLooseName) {
    matchedPairs.forEach((pair) => {
      if (pair.matchedBout) return;
      const oppNorm = normalizePersonKey(pair.opponentName);
      const oppParts = oppNorm.split(' ');
      const oppFirstInit = oppParts[0]?.[0] || '';
      const oppLast = oppParts[oppParts.length - 1] || '';

      const isPairPin = /^(FALL|F|PIN)$/i.test(String(pair.method || ''));

      const candidate = existingEventBouts.find((b) => {
        if (usedBoutIds.has(b.id)) return false;
        if (String(b.weight) !== String(pair.weight)) return false;
        if (
          b.athleteId !== pair.athleteId &&
          normalizePersonKey(b.wrestlerName) !== normalizePersonKey(pair.wrestlerName)
        ) {
          return false;
        }
        if (!relaxedOutcome && b.result !== pair.result) return false;

        const isBoutPin =
          /^(FALL|F|PIN)$/i.test(String(b.method || '')) ||
          /^(FALL|F|PIN)\b/i.test(String(b.scoreDetail || ''));

        if (relaxedOutcome && !isPairPin && b.method !== pair.method && pair.method !== 'DEC') {
          return false;
        }
        if (relaxedOutcome && isPairPin && !isBoutPin && !allowLooseName) {
          return false;
        }

        const bOppNorm = normalizePersonKey(b.opponentName);
        const bParts = bOppNorm.split(' ');
        const bFirstInit = bParts[0]?.[0] || '';
        const bLast = bParts[bParts.length - 1] || '';

        const nameMatches =
          bOppNorm === oppNorm ||
          levenshtein(bOppNorm, oppNorm) <= 3 ||
          Boolean(
            oppLast &&
              bLast === oppLast &&
              (!allowLooseName ? oppFirstInit === bFirstInit : true)
          );

        if (nameMatches) return true;

        if (
          isPairPin &&
          isBoutPin &&
          pair.durationSec != null &&
          b.durationSec != null &&
          Math.abs(Number(pair.durationSec) - Number(b.durationSec)) <= 5
        ) {
          return true;
        }

        return false;
      });

      if (candidate) {
        usedBoutIds.add(candidate.id);
        pair.matchedBout = candidate;
        pair.result = candidate.result;
        pair.matchConfidence = relaxedOutcome ? 'relaxed' : 'exact';
      }
    });
  }

  tryMatchPass(false, false);
  tryMatchPass(true, false);
  tryMatchPass(true, true);

  return {
    gettysburgEntries: matchedPairs,
    matchedCount: matchedPairs.filter((m) => m.matchedBout).length,
    unmatchedCount: matchedPairs.filter((m) => !m.matchedBout).length
  };
}

// ============================================================================
// 3. MAIN WOMEN'S WRESTLING COMMAND CENTER APP (PLUM BURGUNDY #4c0519 / #fb7185)
// ============================================================================
export default function App() {
  const [user, setUser] = useState(null);
  const [cloudStatus, setCloudStatus] = useState('syncing');
  const [cloudSourceDetail, setCloudSourceDetail] = useState('Connecting to wwrest-records...');
  const [loading, setLoading] = useState(false);

  const [seasons, setSeasons] = useState(() => readLocalJson(LS_KEYS.seasons, DEFAULT_SEASONS));
  const [roster, setRoster] = useState(() => readLocalJson(LS_KEYS.roster, []));
  const [competitions, setCompetitions] = useState(() => readLocalJson(LS_KEYS.comps, []));
  const [eventSeries, setEventSeries] = useState(() => readLocalJson(LS_KEYS.events, []));
  const [bouts, setBouts] = useState(() => readLocalJson(LS_KEYS.bouts, []));

  // Navigation: 'home' | 'master' | 'ingest' | 'boxscores' | 'stats' | 'records'
  const [activePillar, setActivePillar] = useState('home');
  const [masterSection, setMasterSection] = useState('roster');
  const [selectedSeason, setSelectedSeason] = useState(DEFAULT_SEASON);
  const [globalSearch, setGlobalSearch] = useState('');
  const [inspectedAthlete, setInspectedAthlete] = useState(null);
  const [statusBanner, setStatusBanner] = useState('');

  async function fetchFromFirebase() {
    setLoading(true);
    setCloudStatus('syncing');
    try {
      await signInAnonymously(auth).catch(() => {});

      const [seasonSnap, rosterSnap, compSnap, eventsSnap, boutsSnap] = await Promise.all([
        getDocs(collection(db, SEASONS_COLLECTION)),
        getDocs(collection(db, ROSTER_COLLECTION)),
        getDocs(collection(db, COMP_COLLECTION)),
        getDocs(collection(db, EVENTS_COLLECTION)),
        getDocs(collection(db, BOUTS_COLLECTION))
      ]);

      let loadedSeasons = seasonSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!loadedSeasons.length) {
        loadedSeasons = DEFAULT_SEASONS;
        const batch = writeBatch(db);
        DEFAULT_SEASONS.forEach((s) => {
          batch.set(doc(db, SEASONS_COLLECTION, s.seasonId), s, { merge: true });
        });
        await batch.commit();
      } else {
        loadedSeasons.sort((a, b) => (b.seasonId || '').localeCompare(a.seasonId || ''));
      }

      const loadedRoster = rosterSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const loadedComps = compSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort(compareEventsChronological);
      const loadedEvents = eventsSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
      const loadedBouts = boutsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      setSeasons(loadedSeasons);
      setRoster(loadedRoster);
      setCompetitions(loadedComps);
      setEventSeries(loadedEvents);
      setBouts(loadedBouts);
      setCloudStatus('synced');
      setCloudSourceDetail(
        `Connected to wwrest-records (${loadedRoster.length} athletes, ${loadedComps.length} events, ${loadedBouts.length} bouts)`
      );

      localStorage.setItem(LS_KEYS.seasons, JSON.stringify(loadedSeasons));
      localStorage.setItem(LS_KEYS.roster, JSON.stringify(loadedRoster));
      localStorage.setItem(LS_KEYS.comps, JSON.stringify(loadedComps));
      localStorage.setItem(LS_KEYS.events, JSON.stringify(loadedEvents));
      localStorage.setItem(LS_KEYS.bouts, JSON.stringify(loadedBouts));
    } catch (err) {
      console.error('[wwrest] Firebase sync error:', err);
      setCloudStatus('error');
      setCloudSourceDetail(err?.message || 'Firestore sync failed');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setUser(u || null));
    fetchFromFirebase();
    return () => unsub();
  }, []);

  const globalSearchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    return roster
      .filter(
        (a) =>
          String(a.name || '').toLowerCase().includes(q) ||
          String(a.weight || '').includes(q) ||
          String(a.hometown || '').toLowerCase().includes(q) ||
          String(a.major || '').toLowerCase().includes(q) ||
          (a.aliases || []).some((al) => String(al).toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [roster, globalSearch]);

  const seasonRoster = useMemo(() => {
    return roster
      .filter((w) => Array.isArray(w.seasons) && w.seasons.includes(selectedSeason))
      .map((w) => {
        const snap = w.seasonMeta?.[selectedSeason];
        return {
          ...w,
          displayWeight: snap?.weight || w.weight || '103',
          displayClassYear: snap?.classYear || w.classYear || ''
        };
      })
      .sort(
        (a, b) =>
          Number(a.displayWeight || 999) - Number(b.displayWeight || 999) ||
          String(a.lastName || a.name || '').localeCompare(String(b.lastName || b.name || ''))
      );
  }, [roster, selectedSeason]);

  const seasonComps = useMemo(() => {
    return competitions
      .filter((c) => c.seasonId === selectedSeason)
      .sort(compareEventsChronological);
  }, [competitions, selectedSeason]);

  const seasonBouts = useMemo(
    () => bouts.filter((b) => b.seasonId === selectedSeason),
    [bouts, selectedSeason]
  );

  const dualStats = useMemo(() => {
    const duals = seasonComps.filter((c) => c.eventType === 'dual');
    let w = 0;
    let l = 0;
    let ccW = 0;
    let ccL = 0;
    for (const d of duals) {
      if (d.teamScoreUs != null && d.teamScoreOpp != null && d.teamScoreUs !== '' && d.teamScoreOpp !== '') {
        const isWin = Number(d.teamScoreUs) > Number(d.teamScoreOpp);
        if (isWin) {
          w++;
          if (d.isConference) ccW++;
        } else {
          l++;
          if (d.isConference) ccL++;
        }
      }
    }
    return { totalDuals: duals.length, w, l, ccW, ccL };
  }, [seasonComps]);

  // --- Roster Mutations ---
  async function persistRosterItem(item) {
    const id = item.id || slugifyId('wrestler', item.name);
    const { firstName, lastName } = splitFirstLastName(item.name);
    const seasonMeta = {
      ...(item.seasonMeta || {}),
      [selectedSeason]: {
        weight: item.weight || '103',
        classYear: item.classYear || ''
      }
    };
    const payload = {
      classYear: '',
      weight: '103',
      height: '',
      hometown: '',
      highSchool: '',
      major: '',
      pronunciation: '',
      ...item,
      id,
      firstName,
      lastName,
      seasonMeta,
      aliases: Array.from(new Set([...(item.aliases || []), ...generateAliases(item.name)]))
    };
    const next = [...roster.filter((r) => r.id !== id), payload];
    setRoster(next);
    localStorage.setItem(LS_KEYS.roster, JSON.stringify(next));
    try {
      await setDoc(doc(db, ROSTER_COLLECTION, id), payload, { merge: true });
      setCloudStatus('synced');
      setStatusBanner(`Saved ${payload.name} to ${ROSTER_COLLECTION}.`);
    } catch (err) {
      console.error('[wwrest] Roster write error:', err);
      setCloudStatus('error');
      setStatusBanner(`Error saving ${payload.name}: ${err?.message}`);
    }
  }

  async function commitParsedRosterRows(rowsToCommit) {
    if (!rowsToCommit.length) return;
    const map = new Map(roster.map((r) => [r.id, r]));
    const batch = writeBatch(db);

    for (const row of rowsToCommit) {
      const targetId = row.linkToAthleteId || slugifyId('wrestler', row.name);
      const prev = map.get(targetId) || {};
      const canonicalName = prev.name || row.name;
      const { firstName, lastName } = splitFirstLastName(canonicalName);
      const seasonsSet = new Set([...(prev.seasons || []), selectedSeason]);
      const updatedSeasonMeta = {
        ...(prev.seasonMeta || {}),
        [selectedSeason]: {
          weight: row.weight || prev.weight || '103',
          classYear: row.classYear || prev.classYear || ''
        }
      };

      const updated = {
        ...prev,
        id: targetId,
        name: canonicalName,
        firstName: prev.firstName || firstName,
        lastName: prev.lastName || lastName,
        classYear: row.classYear || prev.classYear || '',
        weight: row.weight || prev.weight || '103',
        height: row.height || prev.height || '',
        hometown: row.hometown || prev.hometown || '',
        highSchool: row.highSchool || prev.highSchool || '',
        major: row.major || prev.major || '',
        pronunciation: row.pronunciation || prev.pronunciation || '',
        seasons: Array.from(seasonsSet),
        seasonMeta: updatedSeasonMeta,
        aliases: Array.from(
          new Set([
            ...(prev.aliases || []),
            ...generateAliases(canonicalName),
            ...generateAliases(row.name)
          ])
        )
      };

      map.set(targetId, updated);
      batch.set(doc(db, ROSTER_COLLECTION, targetId), updated, { merge: true });
    }

    const nextRoster = Array.from(map.values());
    setRoster(nextRoster);
    localStorage.setItem(LS_KEYS.roster, JSON.stringify(nextRoster));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(`Saved ${rowsToCommit.length} roster entries into ${selectedSeason}.`);
    } catch (err) {
      console.error('[wwrest] Bulk roster write error:', err);
      setCloudStatus('error');
      setStatusBanner(`Bulk import error: ${err?.message}`);
    }
  }

  async function carryOverReturningWrestlers(selectedIds, bumpClassYear = true) {
    if (!selectedIds.length) return;
    const map = new Map(roster.map((r) => [r.id, r]));
    const batch = writeBatch(db);

    for (const id of selectedIds) {
      const prev = map.get(id);
      if (!prev) continue;
      const nextClass = bumpClassYear
        ? CLASS_PROGRESSION[prev.classYear] || prev.classYear || ''
        : prev.classYear || '';
      const updated = {
        ...prev,
        classYear: nextClass,
        seasons: Array.from(new Set([...(prev.seasons || []), selectedSeason])),
        seasonMeta: {
          ...(prev.seasonMeta || {}),
          [selectedSeason]: {
            weight: prev.weight || '103',
            classYear: nextClass
          }
        }
      };
      map.set(id, updated);
      batch.set(doc(db, ROSTER_COLLECTION, id), updated, { merge: true });
    }

    const nextRoster = Array.from(map.values());
    setRoster(nextRoster);
    localStorage.setItem(LS_KEYS.roster, JSON.stringify(nextRoster));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(`Carried over ${selectedIds.length} returning wrestlers to ${selectedSeason}.`);
    } catch (err) {
      console.error('[wwrest] Carry-over write error:', err);
      setCloudStatus('error');
    }
  }

  async function mergeDuplicateAthletes(primaryId, duplicateId) {
    if (!primaryId || !duplicateId || primaryId === duplicateId) return;
    const primary = roster.find((a) => a.id === primaryId);
    const dup = roster.find((a) => a.id === duplicateId);
    if (!primary || !dup) return;

    const { firstName, lastName } = splitFirstLastName(primary.name);
    const merged = {
      ...primary,
      firstName: primary.firstName || firstName,
      lastName: primary.lastName || lastName,
      height: primary.height || dup.height || '',
      hometown: primary.hometown || dup.hometown || '',
      highSchool: primary.highSchool || dup.highSchool || '',
      major: primary.major || dup.major || '',
      pronunciation: primary.pronunciation || dup.pronunciation || '',
      seasons: Array.from(new Set([...(primary.seasons || []), ...(dup.seasons || [])])),
      seasonMeta: { ...(dup.seasonMeta || {}), ...(primary.seasonMeta || {}) },
      aliases: Array.from(
        new Set([
          ...(primary.aliases || []),
          ...(dup.aliases || []),
          ...generateAliases(dup.name)
        ])
      )
    };

    const nextRoster = [...roster.filter((a) => a.id !== primaryId && a.id !== duplicateId), merged];
    setRoster(nextRoster);
    localStorage.setItem(LS_KEYS.roster, JSON.stringify(nextRoster));

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, ROSTER_COLLECTION, primaryId), merged, { merge: true });
      batch.delete(doc(db, ROSTER_COLLECTION, duplicateId));
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(`Merged "${dup.name}" into "${primary.name}".`);
    } catch (err) {
      console.error('[wwrest] Merge athletes error:', err);
      setCloudStatus('error');
    }
  }

  async function deleteRosterItem(id) {
    const next = roster.filter((r) => r.id !== id);
    setRoster(next);
    localStorage.setItem(LS_KEYS.roster, JSON.stringify(next));
    try {
      await deleteDoc(doc(db, ROSTER_COLLECTION, id));
    } catch (err) {
      console.error('[wwrest] Delete roster error:', err);
    }
  }

  // --- Schedule & Canonical Event Series Mutations ---
  async function ensureCanonicalSeries({ rawName, eventType, overrideSeriesId = null }) {
    if (overrideSeriesId) {
      const existing = eventSeries.find((s) => s.id === overrideSeriesId);
      if (existing) {
        const updatedAliases = Array.from(
          new Set([...(existing.aliases || []), canonicalizeEventTitle(rawName), rawName])
        );
        const updatedSeries = { ...existing, aliases: updatedAliases };
        const nextSeriesList = [...eventSeries.filter((s) => s.id !== existing.id), updatedSeries];
        setEventSeries(nextSeriesList);
        localStorage.setItem(LS_KEYS.events, JSON.stringify(nextSeriesList));
        await setDoc(doc(db, EVENTS_COLLECTION, existing.id), updatedSeries, { merge: true });
        return updatedSeries;
      }
    }

    const resolved = resolveCanonicalEventSeries(rawName, eventType, eventSeries);
    if (resolved.series) return resolved.series;

    const id = slugifyId('series', resolved.canonicalTitle || rawName);
    const created = {
      id,
      title: resolved.canonicalTitle || rawName,
      eventType,
      aliases: Array.from(new Set([resolved.canonicalTitle, rawName].filter(Boolean)))
    };
    const nextSeriesList = [...eventSeries.filter((s) => s.id !== id), created].sort((a, b) =>
      String(a.title || '').localeCompare(String(b.title || ''))
    );
    setEventSeries(nextSeriesList);
    localStorage.setItem(LS_KEYS.events, JSON.stringify(nextSeriesList));
    await setDoc(doc(db, EVENTS_COLLECTION, id), created, { merge: true });
    return created;
  }

  async function persistCompetitionItem(comp, overrideSeriesId = null) {
    const series = await ensureCanonicalSeries({
      rawName: comp.name,
      eventType: comp.eventType,
      overrideSeriesId
    });
    const id = comp.id || slugifyId('comp', `${comp.seasonId}_${comp.date}_${comp.name}`);
    const sameDayExisting = competitions.filter(
      (c) =>
        c.seasonId === (comp.seasonId || selectedSeason) &&
        (c.date || '') === (comp.date || '') &&
        c.id !== id
    );
    const defaultOrder =
      comp.eventOrder != null
        ? Number(comp.eventOrder)
        : sameDayExisting.reduce((max, c) => Math.max(max, Number(c.eventOrder) || 0), 0) + 1;
    const payload = {
      ...comp,
      id,
      seasonId: comp.seasonId || selectedSeason,
      eventOrder: defaultOrder,
      canonicalEventId: series.id,
      canonicalEventTitle: series.title
    };
    const next = [...competitions.filter((c) => c.id !== id), payload].sort(
      compareEventsChronological
    );
    setCompetitions(next);
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(next));
    try {
      await setDoc(doc(db, COMP_COLLECTION, id), payload, { merge: true });
      setCloudStatus('synced');
      setStatusBanner(`Saved "${payload.name}" (Series: ${series.title}).`);
    } catch (err) {
      console.error('[wwrest] Competition write error:', err);
      setCloudStatus('error');
    }
  }

  async function reorderSameDayCompetition(compId, direction) {
    const target = competitions.find((c) => c.id === compId);
    if (!target) return;
    const sameDayList = competitions
      .filter(
        (c) => c.seasonId === target.seasonId && (c.date || '') === (target.date || '')
      )
      .sort(compareEventsChronological);
    const idx = sameDayList.findIndex((c) => c.id === compId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sameDayList.length) return;

    const reordered = [...sameDayList];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);

    const updatedMap = new Map();
    const batch = writeBatch(db);
    reordered.forEach((item, i) => {
      const nextItem = { ...item, eventOrder: i + 1 };
      updatedMap.set(item.id, nextItem);
      batch.set(doc(db, COMP_COLLECTION, item.id), { eventOrder: i + 1 }, { merge: true });
    });

    const nextComps = competitions
      .map((c) => updatedMap.get(c.id) || c)
      .sort(compareEventsChronological);
    const nextBouts = bouts.map((b) =>
      updatedMap.has(b.competitionId)
        ? { ...b, eventOrder: updatedMap.get(b.competitionId).eventOrder }
        : b
    );
    bouts.forEach((b) => {
      if (updatedMap.has(b.competitionId)) {
        batch.set(
          doc(db, BOUTS_COLLECTION, b.id),
          { eventOrder: updatedMap.get(b.competitionId).eventOrder },
          { merge: true }
        );
      }
    });

    setCompetitions(nextComps);
    setBouts(nextBouts);
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(nextComps));
    localStorage.setItem(LS_KEYS.bouts, JSON.stringify(nextBouts));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(`Updated same-day event order for ${target.date || 'TBD'}.`);
    } catch (err) {
      console.error('[wwrest] Reorder same-day event error:', err);
      setCloudStatus('error');
    }
  }

  async function commitBulkScheduleRows(rowsToCommit) {
    if (!rowsToCommit.length) return;
    const seriesMap = new Map(eventSeries.map((s) => [s.id, s]));
    const compMap = new Map(competitions.map((c) => [c.id, c]));
    const dayCounters = new Map();
    const batch = writeBatch(db);

    for (let idx = 0; idx < rowsToCommit.length; idx++) {
      const row = rowsToCommit[idx];
      let targetSeries = null;
      if (row.linkToSeriesId && seriesMap.has(row.linkToSeriesId)) {
        const existingSeries = seriesMap.get(row.linkToSeriesId);
        const existingTitle =
          existingSeries.title ||
          (Array.isArray(existingSeries.aliases) && existingSeries.aliases[0]) ||
          canonicalizeEventTitle(row.name) ||
          row.name;
        targetSeries = {
          ...existingSeries,
          id: existingSeries.id,
          title: existingTitle,
          eventType: existingSeries.eventType || row.eventType,
          aliases: Array.from(
            new Set([
              ...(existingSeries.aliases || []),
              existingTitle,
              canonicalizeEventTitle(row.name),
              row.name
            ].filter(Boolean))
          )
        };
      } else {
        const resolved = resolveCanonicalEventSeries(
          row.name,
          row.eventType,
          Array.from(seriesMap.values())
        );
        if (resolved.series) {
          const resTitle =
            resolved.series.title ||
            (Array.isArray(resolved.series.aliases) && resolved.series.aliases[0]) ||
            resolved.canonicalTitle ||
            row.name;
          targetSeries = {
            ...resolved.series,
            title: resTitle,
            aliases: Array.from(
              new Set([...(resolved.series.aliases || []), resTitle, row.name].filter(Boolean))
            )
          };
        } else {
          const cleanTitle = resolved.canonicalTitle || row.name || `Event ${idx + 1}`;
          const sId =
            slugifyId('series', cleanTitle) !== 'series_'
              ? slugifyId('series', cleanTitle)
              : `series_${Date.now()}_${idx}`;
          targetSeries = {
            id: sId,
            title: cleanTitle,
            eventType: row.eventType,
            aliases: Array.from(new Set([cleanTitle, row.name].filter(Boolean)))
          };
        }
      }
      seriesMap.set(targetSeries.id, targetSeries);
      batch.set(doc(db, EVENTS_COLLECTION, targetSeries.id), targetSeries, { merge: true });

      const rawSlug = slugifyId('comp', `${selectedSeason}_${row.date || 'tbd'}_${row.name}`);
      const compId = rawSlug !== 'comp_' ? rawSlug : `comp_${selectedSeason}_${Date.now()}_${idx}`;
      const prevComp = compMap.get(compId) || {};
      const dateKey = row.date || prevComp.date || 'tbd';
      const nextDayOrder = (dayCounters.get(dateKey) || 0) + 1;
      dayCounters.set(dateKey, nextDayOrder);
      const updatedComp = {
        ...prevComp,
        id: compId,
        seasonId: selectedSeason,
        date: row.date || prevComp.date || '',
        eventOrder: prevComp.eventOrder != null ? prevComp.eventOrder : nextDayOrder,
        name: row.name,
        eventType: row.eventType,
        locationType: row.locationType,
        venue: row.venue || prevComp.venue || '',
        startingWeight: row.eventType === 'dual' ? row.startingWeight || '103' : '',
        isConference: Boolean(row.isConference),
        isPostseason: Boolean(row.isPostseason),
        canonicalEventId: targetSeries.id,
        canonicalEventTitle: targetSeries.title || row.name
      };
      compMap.set(compId, updatedComp);
      batch.set(doc(db, COMP_COLLECTION, compId), updatedComp, { merge: true });
    }

    const nextSeries = Array.from(seriesMap.values()).sort((a, b) =>
      String(a.title || '').localeCompare(String(b.title || ''))
    );
    const nextComps = Array.from(compMap.values()).sort(compareEventsChronological);

    setEventSeries(nextSeries);
    setCompetitions(nextComps);
    localStorage.setItem(LS_KEYS.events, JSON.stringify(nextSeries));
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(nextComps));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(`Imported ${rowsToCommit.length} schedule events into ${selectedSeason}.`);
    } catch (err) {
      console.error('[wwrest] Bulk schedule write error:', err);
      setCloudStatus('error');
      setStatusBanner(`Schedule imported locally (Firestore sync warning: ${err?.message})`);
    }
  }

  async function mergeCanonicalSeries(primaryId, duplicateId) {
    if (!primaryId || !duplicateId || primaryId === duplicateId) return;
    const primary = eventSeries.find((s) => s.id === primaryId);
    const dup = eventSeries.find((s) => s.id === duplicateId);
    if (!primary || !dup) return;

    const merged = {
      ...primary,
      aliases: Array.from(new Set([...(primary.aliases || []), ...(dup.aliases || []), dup.title]))
    };

    const batch = writeBatch(db);
    batch.set(doc(db, EVENTS_COLLECTION, primaryId), merged, { merge: true });
    batch.delete(doc(db, EVENTS_COLLECTION, duplicateId));

    const updatedComps = competitions.map((c) => {
      if (c.canonicalEventId !== duplicateId) return c;
      const nextComp = {
        ...c,
        canonicalEventId: primary.id,
        canonicalEventTitle: primary.title
      };
      batch.set(doc(db, COMP_COLLECTION, c.id), nextComp, { merge: true });
      return nextComp;
    });

    const nextSeries = [...eventSeries.filter((s) => s.id !== primaryId && s.id !== duplicateId), merged].sort(
      (a, b) => String(a.title || '').localeCompare(String(b.title || ''))
    );

    setEventSeries(nextSeries);
    setCompetitions(updatedComps);
    localStorage.setItem(LS_KEYS.events, JSON.stringify(nextSeries));
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(updatedComps));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(`Merged event series "${dup.title}" into "${primary.title}".`);
    } catch (err) {
      console.error('[wwrest] Merge event series error:', err);
    }
  }

  async function deleteCompetitionItem(id) {
    const next = competitions.filter((c) => c.id !== id);
    setCompetitions(next);
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(next));
    try {
      await deleteDoc(doc(db, COMP_COLLECTION, id));
    } catch (err) {
      console.error('[wwrest] Delete competition error:', err);
    }
  }

  async function persistSeasonItem(seasonObj) {
    const id = seasonObj.seasonId.trim();
    if (!id) return;
    const payload = {
      seasonId: id,
      label: seasonObj.label?.trim() || id,
      tdPoints: 2,
      techMargin: 10,
      periodsLabel: '2x3:00 Freestyle',
      weightClasses: seasonObj.weightClasses || WEIGHT_CLASSES,
      isActive: Boolean(seasonObj.isActive)
    };
    const next = [...seasons.filter((s) => s.seasonId !== id), payload].sort((a, b) =>
      (b.seasonId || '').localeCompare(a.seasonId || '')
    );
    setSeasons(next);
    localStorage.setItem(LS_KEYS.seasons, JSON.stringify(next));
    try {
      await setDoc(doc(db, SEASONS_COLLECTION, id), payload, { merge: true });
      setCloudStatus('synced');
      setStatusBanner(`Saved season ${payload.label}.`);
    } catch (err) {
      console.error('[wwrest] Season write error:', err);
    }
  }

  // --- Phase 2: Save FloWrestling Tournament CSV Bouts ---
  async function saveFloTournamentBouts({
    competition,
    parsedBouts,
    tournamentFinish,
    tournamentTeamPts
  }) {
    const priorForEvent = bouts.filter(
      (b) => b.competitionId === competition.id && b.source === 'flo_csv'
    );
    const batch = writeBatch(db);

    for (const old of priorForEvent) {
      batch.delete(doc(db, BOUTS_COLLECTION, old.id));
    }

    const createdBouts = parsedBouts.map((b, idx) => {
      const boutId = `bout_${competition.id}_${b.weight}_${b.athleteId}_${idx + 1}`;
      const docObj = {
        id: boutId,
        seasonId: competition.seasonId,
        competitionId: competition.id,
        competitionName: competition.name,
        canonicalEventId: competition.canonicalEventId || '',
        canonicalEventTitle: competition.canonicalEventTitle || competition.name,
        date: competition.date || '',
        eventOrder: competition.eventOrder != null ? Number(competition.eventOrder) : 999,
        eventType: 'tournament',
        source: 'flo_csv',
        weight: b.weight,
        isExhibition: false,
        round: b.round,
        roundOrder: b.roundOrder,
        athleteId: b.athleteId,
        wrestlerName: b.wrestlerName,
        opponentName: b.opponentName,
        opponentSchool: b.opponentSchool,
        result: b.result,
        method: b.method,
        scoreDetail: b.scoreDetail,
        winnerScore: b.winnerScore,
        loserScore: b.loserScore,
        durationSec: b.durationSec,
        td: b.td || 0,
        rv: b.rv || 0,
        esc: b.esc || 0,
        nf: b.nf || 0,
        periodLog: Array.isArray(b.periodLog) ? b.periodLog : []
      };
      batch.set(doc(db, BOUTS_COLLECTION, boutId), docObj, { merge: true });
      return docObj;
    });

    const updatedComp = {
      ...competition,
      tournamentFinish: tournamentFinish || competition.tournamentFinish || '',
      tournamentTeamPts:
        tournamentTeamPts !== '' && tournamentTeamPts != null
          ? Number(tournamentTeamPts)
          : competition.tournamentTeamPts ?? null,
      floCsvImported: true,
      boutCount: createdBouts.length
    };
    batch.set(doc(db, COMP_COLLECTION, competition.id), updatedComp, { merge: true });

    const nextBouts = [
      ...bouts.filter((b) => !(b.competitionId === competition.id && b.source === 'flo_csv')),
      ...createdBouts
    ];
    const nextComps = [...competitions.filter((c) => c.id !== competition.id), updatedComp].sort(
      compareEventsChronological
    );

    setBouts(nextBouts);
    setCompetitions(nextComps);
    localStorage.setItem(LS_KEYS.bouts, JSON.stringify(nextBouts));
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(nextComps));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(
        `Saved ${createdBouts.length} FloWrestling bouts for ${competition.name} into ${BOUTS_COLLECTION}.`
      );
    } catch (err) {
      console.error('[wwrest] Flo CSV save error:', err);
      setCloudStatus('error');
      setStatusBanner(`Saved locally (Firestore error: ${err?.message})`);
    }
  }

  // --- Phase 2C: Enrich Existing Tournament Bouts with TrackWrestling Score Sheet Telemetry ---
  async function enrichTournamentBoutsWithTrack({ competition, matchedPairs }) {
    const validPairs = matchedPairs.filter((p) => p.matchedBout);
    if (!validPairs.length) return;

    const batch = writeBatch(db);
    const updatesById = new Map();

    for (const pair of validPairs) {
      const updated = {
        ...pair.matchedBout,
        td: pair.td,
        rv: pair.rv,
        esc: pair.esc,
        nf: pair.nf,
        trackEnriched: true
      };
      updatesById.set(updated.id, updated);
      batch.set(doc(db, BOUTS_COLLECTION, updated.id), updated, { merge: true });
    }

    const updatedComp = {
      ...competition,
      trackTourneyEnriched: true
    };
    batch.set(doc(db, COMP_COLLECTION, competition.id), updatedComp, { merge: true });

    const nextBouts = bouts.map((b) => updatesById.get(b.id) || b);
    const nextComps = [...competitions.filter((c) => c.id !== competition.id), updatedComp].sort(
      (a, b) => (a.date || '').localeCompare(b.date || '')
    );

    setBouts(nextBouts);
    setCompetitions(nextComps);
    localStorage.setItem(LS_KEYS.bouts, JSON.stringify(nextBouts));
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(nextComps));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(
        `Merged TrackWrestling scoring telemetry onto ${validPairs.length} bouts in ${competition.name}.`
      );
    } catch (err) {
      console.error('[wwrest] Track tournament enrich error:', err);
      setCloudStatus('error');
      setStatusBanner(`Merged locally (Firestore error: ${err?.message})`);
    }
  }

  // --- Phase 2B: Save TrackWrestling Dual Print Score Sheet Bouts ---
  async function saveTrackDualBouts({
    competition,
    parsedBouts,
    teamScoreUs,
    teamScoreOpp,
    teamDeductionUs = 0,
    teamDeductionOpp = 0,
    teamDeductionNote = '',
    tiebreakerWinner = '',
    tiebreakerCriterion = ''
  }) {
    const priorForDual = bouts.filter((b) => b.competitionId === competition.id);
    const batch = writeBatch(db);

    for (const old of priorForDual) {
      batch.delete(doc(db, BOUTS_COLLECTION, old.id));
    }

    const createdBouts = parsedBouts.map((b, idx) => {
      const boutId = `bout_${competition.id}_${b.isExhibition ? 'exh_' : ''}${b.weight}_${idx + 1}`;
      const docObj = {
        id: boutId,
        seasonId: competition.seasonId,
        competitionId: competition.id,
        competitionName: competition.name,
        canonicalEventId: competition.canonicalEventId || '',
        canonicalEventTitle: competition.canonicalEventTitle || competition.name,
        date: competition.date || '',
        eventOrder: competition.eventOrder != null ? Number(competition.eventOrder) : 999,
        eventType: 'dual',
        source: 'track_dual',
        boutOrder: b.boutOrder,
        weight: b.weight,
        isExhibition: Boolean(b.isExhibition),
        round: b.round,
        roundOrder: b.roundOrder,
        athleteId: b.athleteId,
        wrestlerName: b.wrestlerName,
        opponentName: b.opponentName,
        opponentSchool: b.opponentSchool,
        result: b.result,
        method: b.method,
        scoreDetail: b.scoreDetail,
        winnerScore: b.winnerScore,
        loserScore: b.loserScore,
        durationSec: b.durationSec,
        teamPtsFor: b.teamPtsFor,
        teamPtsAgainst: b.teamPtsAgainst,
        td: b.td || 0,
        rv: b.rv || 0,
        esc: b.esc || 0,
        nf: b.nf || 0,
        periodLog: Array.isArray(b.periodLog) ? b.periodLog : []
      };
      batch.set(doc(db, BOUTS_COLLECTION, boutId), docObj, { merge: true });
      return docObj;
    });

    const updatedComp = {
      ...competition,
      teamScoreUs,
      teamScoreOpp,
      teamDeductionUs: Number(teamDeductionUs) || 0,
      teamDeductionOpp: Number(teamDeductionOpp) || 0,
      teamDeductionNote: String(teamDeductionNote || '').trim(),
      tiebreakerWinner: tiebreakerWinner || '',
      tiebreakerCriterion: tiebreakerCriterion || '',
      trackDualImported: true,
      boutCount: createdBouts.length
    };
    batch.set(doc(db, COMP_COLLECTION, competition.id), updatedComp, { merge: true });

    const nextBouts = [
      ...bouts.filter((b) => b.competitionId !== competition.id),
      ...createdBouts
    ];
    const nextComps = [...competitions.filter((c) => c.id !== competition.id), updatedComp].sort(
      compareEventsChronological
    );

    setBouts(nextBouts);
    setCompetitions(nextComps);
    localStorage.setItem(LS_KEYS.bouts, JSON.stringify(nextBouts));
    localStorage.setItem(LS_KEYS.comps, JSON.stringify(nextComps));

    try {
      await batch.commit();
      setCloudStatus('synced');
      setStatusBanner(
        `Saved ${createdBouts.length} dual bouts (${teamScoreUs}-${teamScoreOpp}) for ${competition.name}.`
      );
    } catch (err) {
      console.error('[wwrest] Track dual save error:', err);
      setCloudStatus('error');
      setStatusBanner(`Saved locally (Firestore error: ${err?.message})`);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* =================================================================== */}
      {/* TOP GLOBAL HEADER — PLUM BURGUNDY (#4c0519) + ACCENT (#fb7185)       */}
      {/* =================================================================== */}
      <header
        style={{ backgroundColor: '#4c0519' }}
        className="text-white border-b border-rose-900/70 sticky top-0 z-30"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div
            onClick={() => setActivePillar('home')}
            className="flex items-center gap-3 cursor-pointer group"
          >
            <div
              style={{ background: 'linear-gradient(135deg, #be123c, #fb7185)' }}
              className="w-9 h-9 rounded-xl flex items-center justify-center shadow-lg shadow-black/40"
            >
              {renderLucideIcon(Swords, 'w-5 h-5 text-white')}
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight leading-tight group-hover:text-[#fb7185] transition">
                Gettysburg Women's Wrestling Command Center
              </h1>
              <p className="text-[11px] text-rose-200/80 hidden sm:block">
                Program History and Records • NCAA Freestyle Dual & Tournament SID Analytics
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Wrestler Quick Search */}
            <div className="relative hidden md:block w-52">
              <span className="pointer-events-none absolute left-2.5 top-2 text-rose-200/70">
                {renderLucideIcon(Search, 'h-3.5 w-3.5')}
              </span>
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search wrestler..."
                className="w-full rounded-lg border border-rose-800/80 bg-black/25 py-1.5 pl-8 pr-3 text-xs text-white placeholder-rose-200/60 focus:border-[#fb7185] focus:bg-black/40 focus:outline-none"
              />
              {globalSearchResults.length > 0 && (
                <div className="absolute right-0 z-40 mt-1 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl">
                  {globalSearchResults.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setInspectedAthlete(a);
                        setGlobalSearch('');
                      }}
                      className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs last:border-none hover:bg-rose-50"
                    >
                      <div>
                        <div className="font-bold text-[#4c0519]">{a.name}</div>
                        {a.pronunciation && (
                          <div className="text-[10px] italic text-slate-500">
                            ({a.pronunciation})
                          </div>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {a.weight ? `${a.weight} lbs` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Cloud Sync Status Button */}
            <button
              type="button"
              onClick={fetchFromFirebase}
              disabled={loading}
              title={cloudSourceDetail}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                cloudStatus === 'synced'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                  : cloudStatus === 'syncing'
                  ? 'bg-black/30 text-rose-200 border-rose-800'
                  : 'bg-rose-500/20 text-rose-200 border-rose-400/40 hover:bg-rose-500/30'
              }`}
            >
              {cloudStatus === 'synced' ? (
                <>
                  {renderLucideIcon(Cloud, 'w-3.5 h-3.5 text-emerald-400')}
                  <span>
                    Cloud Synced ({roster.length} / {bouts.length})
                  </span>
                </>
              ) : cloudStatus === 'syncing' ? (
                <>
                  {renderLucideIcon(RefreshCw, 'w-3.5 h-3.5 animate-spin text-[#fb7185]')}
                  <span>Syncing...</span>
                </>
              ) : (
                <>
                  {renderLucideIcon(CloudOff, 'w-3.5 h-3.5 text-rose-300')}
                  <span>Cloud Error</span>
                </>
              )}
            </button>

            {/* Return to Landing Button */}
            {activePillar !== 'home' && (
              <button
                type="button"
                onClick={() => setActivePillar('home')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-black/30 hover:bg-black/45 text-rose-100 border border-rose-800/80 transition cursor-pointer"
              >
                {renderLucideIcon(Home, 'w-4 h-4 text-[#fb7185]')}
                <span>Command Hub</span>
              </button>
            )}
          </div>
        </div>

        {/* PILLAR NAVIGATION SUB-BAR */}
        {activePillar !== 'home' && (
          <div className="bg-black/35 border-t border-rose-900/70 overflow-x-auto">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 py-1.5 text-xs font-semibold whitespace-nowrap">
              {[
                {
                  id: 'master',
                  label: '1. Master Data',
                  icon: Database,
                  activeClass: 'bg-cyan-600 text-white shadow-sm'
                },
                {
                  id: 'ingest',
                  label: '2. Match Ingestion',
                  icon: Upload,
                  activeClass: 'bg-[#fb7185] text-[#4c0519] font-extrabold shadow-sm'
                },
                {
                  id: 'boxscores',
                  label: '3. Event Box Scores',
                  icon: ClipboardList,
                  activeClass: 'bg-indigo-600 text-white shadow-sm'
                },
                {
                  id: 'stats',
                  label: '4. Season & Career',
                  icon: Layers,
                  activeClass: 'bg-emerald-600 text-white shadow-sm'
                },
                {
                  id: 'records',
                  label: '5. Record Book',
                  icon: Trophy,
                  activeClass: 'bg-rose-600 text-white shadow-sm'
                }
              ].map((nav) => {
                const active = activePillar === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => setActivePillar(nav.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      active
                        ? nav.activeClass
                        : 'text-rose-200/80 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {renderLucideIcon(nav.icon, 'w-3.5 h-3.5')}
                    <span>{nav.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* STATUS BANNER */}
      {statusBanner && (
        <div className="bg-rose-50 border-b border-rose-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between text-xs font-medium text-[#4c0519]">
            <span className="inline-flex items-center gap-1.5">
              {renderLucideIcon(CheckCircle2, 'h-4 w-4 text-rose-600')}
              {statusBanner}
            </span>
            <button
              type="button"
              onClick={() => setStatusBanner('')}
              className="text-rose-800 hover:text-[#4c0519] p-0.5"
            >
              {renderLucideIcon(X, 'h-3.5 w-3.5')}
            </button>
          </div>
        </div>
      )}

      {/* ATHLETE QUICK INSPECT MODAL */}
      {inspectedAthlete && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-[#4c0519]">{inspectedAthlete.name}</h3>
                <p className="text-xs text-slate-500">
                  {inspectedAthlete.weight ? `${inspectedAthlete.weight} lbs` : 'Unassigned'} •{' '}
                  {inspectedAthlete.classYear || 'Class N/A'}{' '}
                  {inspectedAthlete.height ? `• ${inspectedAthlete.height}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedAthlete(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>
            <div className="text-xs space-y-1.5 text-slate-700">
              <div>
                <strong>Pronunciation:</strong> {inspectedAthlete.pronunciation || '—'}
              </div>
              <div>
                <strong>Hometown:</strong> {inspectedAthlete.hometown || '—'}
              </div>
              <div>
                <strong>High School:</strong> {inspectedAthlete.highSchool || '—'}
              </div>
              <div>
                <strong>Major:</strong> {inspectedAthlete.major || '—'}
              </div>
              <div>
                <strong>Seasons & Weights:</strong>{' '}
                {(inspectedAthlete.seasons || [])
                  .map((s) => {
                    const snap = inspectedAthlete.seasonMeta?.[s];
                    return snap ? `${s} (${snap.weight} / ${snap.classYear || '—'})` : s;
                  })
                  .join(', ') || '—'}
              </div>
              <div>
                <strong>Track/Flo Aliases:</strong>{' '}
                {(inspectedAthlete.aliases || []).join(', ') || '—'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        {activePillar === 'home' ? (
          <FivePillarLandingPage
            seasons={seasons}
            selectedSeason={selectedSeason}
            setSelectedSeason={setSelectedSeason}
            seasonRoster={seasonRoster}
            seasonComps={seasonComps}
            seasonBouts={seasonBouts}
            dualStats={dualStats}
            onOpenPillar={(pillarId, subSection) => {
              if (subSection) setMasterSection(subSection);
              setActivePillar(pillarId);
            }}
          />
        ) : activePillar === 'master' ? (
          <MasterDataSection
            seasons={seasons}
            selectedSeason={selectedSeason}
            setSelectedSeason={setSelectedSeason}
            seasonRoster={seasonRoster}
            allRoster={roster}
            seasonComps={seasonComps}
            allCompetitions={competitions}
            eventSeries={eventSeries}
            masterSection={masterSection}
            setMasterSection={setMasterSection}
            onSaveWrestler={persistRosterItem}
            onCommitBulkRoster={commitParsedRosterRows}
            onCarryOverReturners={carryOverReturningWrestlers}
            onMergeAthletes={mergeDuplicateAthletes}
            onDeleteWrestler={deleteRosterItem}
            onSaveComp={persistCompetitionItem}
            onReorderComp={reorderSameDayCompetition}
            onCommitBulkSchedule={commitBulkScheduleRows}
            onMergeSeries={mergeCanonicalSeries}
            onDeleteComp={deleteCompetitionItem}
            onSaveSeason={persistSeasonItem}
            onNotify={setStatusBanner}
          />
        ) : activePillar === 'ingest' ? (
          <MatchIngestionSection
            seasons={seasons}
            selectedSeason={selectedSeason}
            setSelectedSeason={setSelectedSeason}
            seasonComps={seasonComps}
            allRoster={roster}
            existingBouts={bouts}
            onSaveFloTournament={saveFloTournamentBouts}
            onEnrichTournamentTrack={enrichTournamentBoutsWithTrack}
            onSaveTrackDual={saveTrackDualBouts}
            onGoToSchedule={() => {
              setMasterSection('schedule');
              setActivePillar('master');
            }}
          />
        ) : activePillar === 'boxscores' ? (
          <EventBoxScoresSection
            seasons={seasons}
            selectedSeason={selectedSeason}
            setSelectedSeason={setSelectedSeason}
            seasonComps={seasonComps}
            allBouts={bouts}
            onNotify={setStatusBanner}
          />
        ) : activePillar === 'stats' ? (
          <SeasonCareerCompilerSection
            seasons={seasons}
            selectedSeason={selectedSeason}
            setSelectedSeason={setSelectedSeason}
            allRoster={roster}
            allCompetitions={competitions}
            allBouts={bouts}
            onNotify={setStatusBanner}
          />
        ) : (
          <RecordBookSection
            seasons={seasons}
            allRoster={roster}
            allCompetitions={competitions}
            allBouts={bouts}
            onNotify={setStatusBanner}
          />
        )}
      </main>

      {/* LANDING PAGE FOOTER WITH COMMAND HUBS LINK */}
      {activePillar === 'home' && (
        <footer className="border-t border-slate-200 bg-white mt-auto">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <span>Gettysburg College Women's Wrestling Command Center • wwrest-records</span>
            <a
              href="https://www.bulletscheduling.online"
              className="inline-flex items-center gap-1.5 font-bold text-[#4c0519] hover:text-rose-700 transition"
            >
              <span>All Sport Command Hubs (bulletscheduling.online)</span>
              {renderLucideIcon(ExternalLink, 'h-3.5 w-3.5')}
            </a>
          </div>
        </footer>
      )}
    </div>
  );
}

// ============================================================================
// 4. FIVE-PILLAR COMMAND HUB LANDING PAGE
// ============================================================================
function FivePillarLandingPage({
  seasons,
  selectedSeason,
  setSelectedSeason,
  seasonRoster,
  seasonComps,
  seasonBouts,
  dualStats,
  onOpenPillar
}) {
  const weightsCovered = WEIGHT_CLASSES.filter((w) =>
    seasonRoster.some((r) => String(r.displayWeight) === w)
  ).length;
  const tourneys = seasonComps.filter((c) => c.eventType === 'tournament');

  const pillars = [
    {
      id: 'master',
      step: 'PILLAR 1',
      title: 'Master Data & Schedule',
      subtitle: '8-Field Roster (103–207), Cross-Season Matching & Canonical Events',
      description:
        'Manage Name, Class, Weight (103–207), Height, Hometown, High School, Major, and Pronunciation, plus tab-separated Sheets imports and event series.',
      icon: Database,
      metric: `${seasonRoster.length} Wrestlers • ${seasonComps.length} Events`,
      actionLabel: 'Open Master Data'
    },
    {
      id: 'ingest',
      step: 'PILLAR 2',
      title: 'Match & Tournament Ingestion',
      subtitle: 'NCAA Women\'s Dual Score Sheet + FloWrestling CSV Parser',
      description:
        'Paste TrackWrestling Dual Print Score Sheets (2-period freestyle, 10-pt TF, 5/4/3 classification pts) or upload FloWrestling tournament CSV exports.',
      icon: Upload,
      metric: `${seasonBouts.length} Bouts Ingested`,
      actionLabel: 'Open Match Ingestion'
    },
    {
      id: 'boxscores',
      step: 'PILLAR 3',
      title: 'Event Box Scores & Recaps',
      subtitle: 'Enhanced Dual & Tournament Sidearm HTML Box Scores',
      description:
        'Generate enhanced dual box scores with expandable Period 1–2 freestyle scoring logs and tournament summary tables for gettysburgsports.com.',
      icon: ClipboardList,
      metric: `${dualStats.totalDuals} Duals • ${tourneys.length} Tourneys`,
      actionLabel: 'Open Event Box Scores'
    },
    {
      id: 'stats',
      step: 'PILLAR 4',
      title: 'Season & Career Compiler',
      subtitle: 'Team Totals, Individual Splits, Avg Win Time & Fastest Pins',
      description:
        'Compile one-step season and career statistical tables with expandable bout-by-bout logs, bonus-point rates, and InDesign TSV meet notes.',
      icon: Layers,
      metric: `${seasonBouts.length} Season Bouts`,
      actionLabel: 'Open Season & Career Stats'
    },
    {
      id: 'records',
      step: 'PILLAR 5',
      title: 'Record Book & Bout History',
      subtitle: 'All-Time Leaderboards & Weight-Class Filterable History (103–207)',
      description:
        'Explore career and single-season leaderboards filterable by weight class, longest win streaks, fastest pins, and complete athlete bout histories.',
      icon: BookOpen,
      metric: '103–207 • Career & Season',
      actionLabel: 'Open Record Book'
    }
  ];

  return (
    <div className="space-y-6">
      {/* SEASON SNAPSHOT BAR */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Active Season View
            </div>
            <select
              aria-label="Select Season"
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="mt-1 bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 text-sm font-extrabold text-[#4c0519] focus:outline-none focus:ring-2 focus:ring-rose-800"
            >
              {seasons.map((s) => (
                <option key={s.seasonId} value={s.seasonId}>
                  {s.label} Season
                </option>
              ))}
            </select>
          </div>

          <div className="h-9 w-px bg-slate-200 hidden sm:block" />

          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Dual Record
            </div>
            <div className="text-xl font-black text-[#4c0519]">
              {dualStats.w}-{dualStats.l}{' '}
              <span className="text-xs font-semibold text-slate-500">
                (Conf {dualStats.ccW}-{dualStats.ccL})
              </span>
            </div>
          </div>

          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Roster Coverage
            </div>
            <div className="text-xl font-black text-slate-900">
              {seasonRoster.length}{' '}
              <span className="text-xs font-semibold text-slate-500">
                ({weightsCovered}/10 weights)
              </span>
            </div>
          </div>

          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Scheduled Events
            </div>
            <div className="text-xl font-black text-slate-900">
              {seasonComps.length}{' '}
              <span className="text-xs font-semibold text-slate-500">
                ({dualStats.totalDuals}D / {tourneys.length}T)
              </span>
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onOpenPillar('master', 'roster')}
            style={{ backgroundColor: '#4c0519' }}
            className="inline-flex items-center gap-1.5 hover:opacity-90 text-white text-xs font-bold px-3.5 py-2 rounded-md transition cursor-pointer"
          >
            {renderLucideIcon(Users, 'h-3.5 w-3.5 text-[#fb7185]')}
            Manage Roster
          </button>
          <button
            type="button"
            onClick={() => onOpenPillar('ingest')}
            className="inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold px-3.5 py-2 rounded-md transition cursor-pointer"
          >
            {renderLucideIcon(Upload, 'h-3.5 w-3.5')}
            Ingest Matches
          </button>
        </div>
      </div>

      {/* 5-PILLAR CARD GRID */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {pillars.map((p) => (
          <div
            key={p.id}
            onClick={() => onOpenPillar(p.id)}
            className="bg-white rounded-xl border border-slate-200 hover:border-[#4c0519] shadow-sm hover:shadow-md transition cursor-pointer flex flex-col justify-between overflow-hidden group"
          >
            <div>
              <div
                style={{ backgroundColor: '#4c0519', borderBottomColor: '#fb7185' }}
                className="text-white px-5 py-3.5 border-b-2 flex items-center justify-between"
              >
                <span
                  style={{ color: '#fb7185' }}
                  className="text-[11px] font-extrabold tracking-wider"
                >
                  {p.step}
                </span>
              </div>

              <div className="p-5 space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-lg bg-rose-50 border border-rose-200 text-[#4c0519] flex items-center justify-center shrink-0">
                    {renderLucideIcon(p.icon, 'h-5 w-5')}
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900 group-hover:text-[#4c0519] transition">
                      {p.title}
                    </h2>
                    <p className="text-xs font-semibold text-slate-500">{p.subtitle}</p>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed pt-1">{p.description}</p>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">{p.metric}</span>
              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#4c0519] group-hover:translate-x-0.5 transition">
                {p.actionLabel}
                {renderLucideIcon(ArrowRight, 'h-3.5 w-3.5')}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 7. PILLAR 3: ENHANCED EVENT BOX SCORES & SIDEARM HTML GENERATOR
// ============================================================================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}

function getInlinePlaceBadgeHtml(placeStr) {
  if (!placeStr) return '';
  const p = String(placeStr).toLowerCase();
  let bg = '#ffe4e6';
  let fg = '#4c0519';
  let border = '#fda4af';
  if (p.startsWith('1st')) {
    bg = '#fbbf24';
    fg = '#451a03';
    border = '#d97706';
  } else if (p.startsWith('2nd')) {
    bg = '#e2e8f0';
    fg = '#0f172a';
    border = '#94a3b8';
  } else if (p.startsWith('3rd')) {
    bg = '#fed7aa';
    fg = '#431407';
    border = '#fb923c';
  }
  return `<span style="display:inline-block;background:${bg};color:${fg};border:1px solid ${border};border-radius:4px;padding:1px 7px;font-size:11px;font-weight:800;margin-left:8px;">${escapeHtml(
    placeStr
  )} Place</span>`;
}

function buildEnhancedTournamentSidearmHtml(comp, eventBouts) {
  const weightGroups = new Map();
  for (const b of eventBouts) {
    const wt = String(b.weight || '');
    if (!weightGroups.has(wt)) weightGroups.set(wt, []);
    weightGroups.get(wt).push(b);
  }

  const sortedWeights = Array.from(weightGroups.keys()).sort((a, b) => Number(a) - Number(b));
  const tablesHtml = sortedWeights
    .map((wt) => {
      const wtBouts = weightGroups.get(wt);
      const byAthlete = new Map();
      for (const b of wtBouts) {
        const key = b.athleteId || b.wrestlerName;
        if (!byAthlete.has(key)) {
          byAthlete.set(key, {
            wrestlerName: b.wrestlerName,
            bouts: [],
            wins: 0,
            losses: 0,
            placeFinish: ''
          });
        }
        const entry = byAthlete.get(key);
        entry.bouts.push(b);
        if (b.result === 'W') entry.wins++;
        if (b.result === 'L') entry.losses++;
        const pl = inferPlacementFromRound(b.round, b.result);
        if (pl) entry.placeFinish = pl;
      }

      const athletes = Array.from(byAthlete.values()).sort((a, b) =>
        a.wrestlerName.localeCompare(b.wrestlerName)
      );

      const bodyRows = athletes
        .map((ath) => {
          ath.bouts.sort((a, b) => (a.roundOrder || 0) - (b.roundOrder || 0));
          const subHeader = `<tr style="background:#e2e8f0;border-top:2px solid #94a3b8;border-bottom:1px solid #cbd5e1;">
      <td colspan="4" style="padding:7px 10px;font-weight:800;color:#0f172a;font-size:13px;">
        ${escapeHtml(ath.wrestlerName)} <span style="font-weight:700;color:#334155;">(${ath.wins}-${
            ath.losses
          })</span>${getInlinePlaceBadgeHtml(ath.placeFinish)}
      </td>
    </tr>`;

          const boutRows = ath.bouts
            .map((b, idx) => {
              const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
              const resColor =
                b.result === 'W' ? '#047857' : b.result === 'L' ? '#be123c' : '#475569';
              const oppLabel = b.opponentSchool
                ? `<strong>${escapeHtml(b.opponentName)}</strong> <span style="color:#64748b;">(${escapeHtml(
                    b.opponentSchool
                  )})</span>`
                : `<strong>${escapeHtml(b.opponentName)}</strong>`;
              return `<tr style="background:${rowBg};border-bottom:1px solid #e2e8f0;">
      <td style="padding:6px 10px;color:#334155;white-space:nowrap;">${escapeHtml(
        b.round || '—'
      )}</td>
      <td style="padding:6px 10px;color:#0f172a;">${oppLabel}</td>
      <td style="padding:6px 10px;text-align:center;font-weight:800;color:${resColor};">${escapeHtml(
                b.result
              )}</td>
      <td style="padding:6px 10px;font-family:monospace;font-weight:700;color:#002F6C;white-space:nowrap;">${escapeHtml(
        b.scoreDetail
      )}</td>
    </tr>`;
            })
            .join('\n');

          return `${subHeader}\n${boutRows}`;
        })
        .join('\n');

      return `<table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-family:Arial,sans-serif;font-size:13px;border:1px solid #cbd5e1;">
  <thead>
    <tr style="background:#002F6C;color:#ffffff;">
      <th colspan="4" style="padding:9px 12px;text-align:left;font-size:14px;font-weight:800;letter-spacing:0.02em;">${escapeHtml(
        wt
      )} lbs</th>
    </tr>
    <tr style="background:#1e293b;color:#f8fafc;font-size:11px;text-transform:uppercase;">
      <th style="padding:6px 10px;text-align:left;width:150px;">Round</th>
      <th style="padding:6px 10px;text-align:left;">Opponent</th>
      <th style="padding:6px 10px;text-align:center;width:54px;">W/L</th>
      <th style="padding:6px 10px;text-align:left;width:140px;">Result</th>
    </tr>
  </thead>
  <tbody>
${bodyRows}
  </tbody>
</table>`;
    })
    .join('\n');

  const metaLine = [
    comp.date,
    comp.venue,
    comp.tournamentFinish ? `Team Finish: ${comp.tournamentFinish}` : '',
    comp.tournamentTeamPts != null ? `Team Points: ${comp.tournamentTeamPts}` : ''
  ]
    .filter(Boolean)
    .join(' • ');

  return `<div style="font-family:Arial,sans-serif;max-width:860px;">
  <div style="margin-bottom:10px;font-size:13px;color:#334155;font-weight:700;">${escapeHtml(
    metaLine
  )}</div>
${tablesHtml}
</div>`;
}

function buildEnhancedDualSidearmHtml(comp, eventBouts, brandCfg) {
  const ordered = eventBouts
    .slice()
    .sort((a, b) => (a.boutOrder || 0) - (b.boutOrder || 0));
  const varsity = ordered.filter((b) => !b.isExhibition);
  const exhibition = ordered.filter((b) => b.isExhibition);

  const oppName = comp.name.replace(/^(vs\.?|at|@)\s+/i, '').trim() || 'Opponent';
  const oppCode = (brandCfg.oppCode || 'OPP').trim().toUpperCase() || 'OPP';
  const dedUs = Number(comp.teamDeductionUs || 0);
  const dedOpp = Number(comp.teamDeductionOpp || 0);
  const rawBoutUs = varsity.reduce((acc, b) => acc + (b.teamPtsFor || 0), 0);
  const rawBoutOpp = varsity.reduce((acc, b) => acc + (b.teamPtsAgainst || 0), 0);
  const tbWinner = comp.tiebreakerWinner || '';
  const usScore =
    comp.teamScoreUs ?? Math.max(0, rawBoutUs - dedUs) + (tbWinner === 'us' ? 1 : 0);
  const oppScore =
    comp.teamScoreOpp ?? Math.max(0, rawBoutOpp - dedOpp) + (tbWinner === 'opp' ? 1 : 0);

  const gettIsHome = comp.locationType !== 'away';

  let runUs = 0;
  let runOpp = 0;

  const normalizePeriodTokens = (tokens) =>
    (tokens || []).map((t) => t.replace(/^Td(\d+)$/i, 'TD$1'));

  const getStoppageInfo = (b, periods) => {
    const method = String(b.method || '').toUpperCase();
    const timeStr = formatDuration(b.durationSec);
    if (!['FALL', 'TF', 'INJ', 'DEF'].includes(method) && !timeStr) return null;
    const label =
      method === 'FALL'
        ? timeStr
          ? `FALL ${timeStr}`
          : 'FALL'
        : timeStr || method;
    const endPeriod = periods[1].us.length === 0 && periods[1].opp.length === 0 ? 1 : 2;
    return { label, endPeriod };
  };

  const getBoutFinalScores = (b) => {
    if (b.winnerScore != null && b.loserScore != null) {
      return b.result === 'W'
        ? { usFinal: b.winnerScore, oppFinal: b.loserScore }
        : { usFinal: b.loserScore, oppFinal: b.winnerScore };
    }
    return { usFinal: '—', oppFinal: '—' };
  };

  const renderPeriodSubtable = (b) => {
    const periods =
      Array.isArray(b.periodLog) && b.periodLog.length >= 2
        ? [b.periodLog[0], b.periodLog[1]]
        : [
            { period: 1, us: [], opp: [] },
            { period: 2, us: [], opp: [] }
          ];
    const stoppage = getStoppageInfo(b, periods);
    const { usFinal, oppFinal } = getBoutFinalScores(b);

    const renderCell = (tokens, pNum, isWinnerSide) => {
      const norm = normalizePeriodTokens(tokens);
      const badgeHtml =
        stoppage && stoppage.endPeriod === pNum && isWinnerSide
          ? ` <span style="display:inline-block;background:#e2e8f0;color:#1e293b;border:1px solid #94a3b8;border-radius:4px;padding:0 5px;font-size:10px;font-weight:800;margin-left:4px;">${escapeHtml(
              stoppage.label
            )}</span>`
          : '';
      const text = norm.length ? escapeHtml(norm.join(' ')) : badgeHtml ? '' : '—';
      return `${text}${badgeHtml}`;
    };

    return `<table style="width:100%;border-collapse:collapse;font-size:12px;background:#f8fafc;border:1px solid #cbd5e1;">
      <thead>
        <tr style="background:#334155;color:#ffffff;font-size:10px;text-transform:uppercase;">
          <th style="padding:4px 8px;text-align:left;">Wrestler</th>
          <th style="padding:4px 8px;text-align:left;">Period 1 (3:00)</th>
          <th style="padding:4px 8px;text-align:left;">Period 2 (3:00)</th>
          <th style="padding:4px 8px;text-align:center;width:58px;">Final</th>
        </tr>
      </thead>
      <tbody>
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:5px 8px;font-weight:700;color:#0f172a;white-space:nowrap;">
            <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${escapeHtml(
              brandCfg.gettHex
            )};margin-right:6px;vertical-align:middle;"></span>${escapeHtml(b.wrestlerName)}
          </td>
          <td style="padding:5px 8px;font-family:monospace;color:#1e293b;">${renderCell(
            periods[0].us,
            1,
            b.result === 'W'
          )}</td>
          <td style="padding:5px 8px;font-family:monospace;color:#1e293b;">${renderCell(
            periods[1].us,
            2,
            b.result === 'W'
          )}</td>
          <td style="padding:5px 8px;text-align:center;font-family:monospace;font-weight:800;color:#002F6C;">${usFinal}</td>
        </tr>
        <tr>
          <td style="padding:5px 8px;font-weight:700;color:#0f172a;white-space:nowrap;">
            <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${escapeHtml(
              brandCfg.oppHex
            )};margin-right:6px;vertical-align:middle;"></span>${escapeHtml(b.opponentName)}
          </td>
          <td style="padding:5px 8px;font-family:monospace;color:#1e293b;">${renderCell(
            periods[0].opp,
            1,
            b.result === 'L'
          )}</td>
          <td style="padding:5px 8px;font-family:monospace;color:#1e293b;">${renderCell(
            periods[1].opp,
            2,
            b.result === 'L'
          )}</td>
          <td style="padding:5px 8px;text-align:center;font-family:monospace;font-weight:800;color:#334155;">${oppFinal}</td>
        </tr>
      </tbody>
    </table>`;
  };

  const varsityRowsHtml = varsity
    .map((b, idx) => {
      runUs += Number(b.teamPtsFor || 0);
      runOpp += Number(b.teamPtsAgainst || 0);
      const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      const isForfeit = String(b.method || '').toUpperCase() === 'FOR';
      const summaryLine =
        b.result === 'W'
          ? `<strong>${escapeHtml(b.wrestlerName)}</strong> (GC) over ${escapeHtml(
              b.opponentName
            )} (${escapeHtml(oppCode)})`
          : `<strong>${escapeHtml(b.opponentName)}</strong> (${escapeHtml(
              oppCode
            )}) over ${escapeHtml(b.wrestlerName)} (GC)`;

      const leftRun = gettIsHome ? runOpp : runUs;
      const rightRun = gettIsHome ? runUs : runOpp;

      return `<tr style="background:${rowBg};border-bottom:1px solid #e2e8f0;">
      <td style="padding:7px 6px 7px 10px;width:24px;text-align:center;color:#002F6C;font-size:11px;">${
        isForfeit ? '' : '▾'
      }</td>
      <td style="padding:7px 10px;font-weight:800;color:#002F6C;white-space:nowrap;">${escapeHtml(
        b.weight
      )}</td>
      <td style="padding:7px 10px;color:#0f172a;">
        ${
          isForfeit
            ? `<div>${summaryLine}</div>`
            : `<details>
          <summary style="cursor:pointer;list-style:none;">${summaryLine}</summary>
          <div style="margin-top:6px;">${renderPeriodSubtable(b)}</div>
        </details>`
        }
      </td>
      <td style="padding:7px 10px;font-family:monospace;font-weight:700;color:#002F6C;white-space:nowrap;">${escapeHtml(
        b.scoreDetail
      )}</td>
      <td style="padding:7px 10px;text-align:center;font-weight:800;color:#0f172a;">${leftRun}</td>
      <td style="padding:7px 10px;text-align:center;font-weight:800;color:#0f172a;">${rightRun}</td>
    </tr>`;
    })
    .join('\n');

  const exhSectionHtml =
    exhibition.length > 0
      ? `<table style="width:100%;border-collapse:collapse;margin-top:14px;font-family:Arial,sans-serif;font-size:13px;border:1px solid #cbd5e1;">
  <thead>
    <tr style="background:#1e293b;color:#ffffff;">
      <th colspan="4" style="padding:8px 12px;text-align:left;font-size:13px;font-weight:800;">Extra / Exhibition Matches</th>
    </tr>
  </thead>
  <tbody>
${exhibition
  .map((b, idx) => {
    const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    const isForfeit = String(b.method || '').toUpperCase() === 'FOR';
    const summaryLine =
      b.result === 'W'
        ? `<strong>${escapeHtml(b.wrestlerName)}</strong> (GC) over ${escapeHtml(
            b.opponentName
          )} (${escapeHtml(oppCode)})`
        : `<strong>${escapeHtml(b.opponentName)}</strong> (${escapeHtml(
            oppCode
          )}) over ${escapeHtml(b.wrestlerName)} (GC)`;
    return `<tr style="background:${rowBg};border-bottom:1px solid #e2e8f0;">
      <td style="padding:7px 6px 7px 10px;width:24px;text-align:center;color:#9f1239;font-size:11px;">${
        isForfeit ? '' : '▾'
      }</td>
      <td style="padding:7px 10px;font-weight:800;color:#9f1239;width:64px;">*${escapeHtml(
        b.weight
      )}</td>
      <td style="padding:7px 10px;color:#0f172a;">
        ${
          isForfeit
            ? `<div>${summaryLine}</div>`
            : `<details>
          <summary style="cursor:pointer;list-style:none;">${summaryLine}</summary>
          <div style="margin-top:6px;">${renderPeriodSubtable(b)}</div>
        </details>`
        }
      </td>
      <td style="padding:7px 10px;font-family:monospace;font-weight:700;color:#002F6C;width:130px;">${escapeHtml(
        b.scoreDetail
      )}</td>
    </tr>`;
  })
  .join('\n')}
  </tbody>
</table>`
      : '';

  const gettLogoHtml = brandCfg.gettLogo
    ? `<img src="${escapeHtml(
        brandCfg.gettLogo
      )}" alt="Gettysburg" style="height:46px;width:46px;object-fit:contain;display:block;margin:0 auto 6px auto;" />`
    : '';
  const oppLogoHtml = brandCfg.oppLogo
    ? `<img src="${escapeHtml(
        brandCfg.oppLogo
      )}" alt="${escapeHtml(
        oppName
      )}" style="height:46px;width:46px;object-fit:contain;display:block;margin:0 auto 6px auto;" />`
    : '';

  const leftTeam = gettIsHome
    ? { name: oppName, code: oppCode, score: oppScore, logoHtml: oppLogoHtml, color: '#334155' }
    : { name: 'Gettysburg', code: 'GC', score: usScore, logoHtml: gettLogoHtml, color: '#002F6C' };
  const rightTeam = gettIsHome
    ? { name: 'Gettysburg', code: 'GC', score: usScore, logoHtml: gettLogoHtml, color: '#002F6C' }
    : { name: oppName, code: oppCode, score: oppScore, logoHtml: oppLogoHtml, color: '#334155' };

  const formattedDate = formatDisplayDateMDY(comp.date);
  const metaLine = [formattedDate, comp.venue].filter(Boolean).join(' • ');

  return `<div style="font-family:Arial,sans-serif;max-width:860px;">
  ${
    metaLine
      ? `<div style="margin-bottom:10px;padding:9px 14px;background:#f1f5f9;border:1px solid #cbd5e1;border-left:4px solid #002F6C;border-radius:6px;font-size:15px;font-weight:800;color:#0f172a;">${escapeHtml(
          metaLine
        )}</div>`
      : ''
