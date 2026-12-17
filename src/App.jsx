import React, { useEffect, useMemo, useState } from 'react';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import {
  initializeFirestore,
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

// ============================================================================
// SAFE ICON RENDERER
// ============================================================================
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
// 0. FIREBASE INITIALIZATION & CONSTANTS (wwrest-records)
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
const db = initializeFirestore(app, {
  experimentalForceLongPolling: true
});

const ROSTER_COLLECTION = 'master_roster';
const COMP_COLLECTION = 'master_competitions';
const EVENTS_COLLECTION = 'master_events';
const SEASONS_COLLECTION = 'master_seasons';
const BOUTS_COLLECTION = 'master_bouts';

/**
 * Safely writes a single Firestore document after attempting anonymous sign-in.
 */
async function safeSetDoc(collectionName, docId, payload) {
  await signInAnonymously(auth).catch(() => {});
  await setDoc(doc(db, collectionName, docId), payload, { merge: true });
}

/**
 * Safely commits a batched Firestore operation after attempting anonymous sign-in.
 */
async function safeBatchCommit(buildFn) {
  await signInAnonymously(auth).catch(() => {});
  const batch = writeBatch(db);
  buildFn(batch, db);
  await batch.commit();
}

/**
 * Safely deletes a Firestore document after attempting anonymous sign-in.
 */
async function safeDeleteDoc(collectionName, docId) {
  await signInAnonymously(auth).catch(() => {});
  await deleteDoc(doc(db, collectionName, docId));
}

const WEIGHT_CLASSES = ['103', '110', '117', '124', '131', '138', '145', '160', '180', '207'];
const DEFAULT_SEASON = '2026-27';

const LS_KEYS = {
  seasons: 'wwrest_seasons_v1',
  roster: 'wwrest_roster_v1',
  comps: 'wwrest_comps_v1',
  events: 'wwrest_events_v1',
  bouts: 'wwrest_bouts_v1'
};

const DEFAULT_SEASONS = [
  {
    seasonId: '2026-27',
    label: '2026-27',
    tdPoints: 2,
    weightClasses: WEIGHT_CLASSES,
    isActive: true
  },
  {
    seasonId: '2025-26',
    label: '2025-26',
    tdPoints: 2,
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

function writeLocalJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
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
  return 'bg-fuchsia-100 text-fuchsia-950 border border-fuchsia-300';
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
  const r = String(roundName || '').toLowerCase().trim();
  if (!r) return 50;

  // Pool / Round Robin stages (e.g., "Pool A - Round 1", "Round Robin 2", "RR Rd 1")
  const poolMatch = r.match(/(?:pool(?:\s+[a-z0-9]+)?|round\s*robin|rr)[^0-9]*(\d+)?/i);
  if (poolMatch) {
    const poolNum = poolMatch[1] ? Math.min(Number(poolMatch[1]), 8) : 1;
    return poolNum;
  }

  if (r.includes('pigtail') || r.includes('prelim')) return 9;

  // Championship bracket progression (Round of 64 -> 32 -> 16 -> Quarters -> Semis -> Finals)
  const roundOfMatch = r.match(/round\s+of\s+(\d+)/i);
  if (roundOfMatch) {
    const size = Number(roundOfMatch[1]);
    if (size >= 64) return 10;
    if (size === 32) return 20;
    if (size === 16) return 30;
    return 35;
  }

  // Consolation bracket progression ("Consi of 32 #1/#2", "Consi of 16 #1/#2", "Consi of 8 #1/#2", "Consi of 4")
  const consiOfMatch = r.match(/consi(?:olation)?\s+of\s+(\d+)(?:\s*#(\d+))?/i);
  if (consiOfMatch) {
    const bracketSize = Number(consiOfMatch[1]);
    const subStep = consiOfMatch[2] ? Math.max(0, Number(consiOfMatch[2]) - 1) : 0;
    if (bracketSize >= 32) return 24 + subStep * 4;
    if (bracketSize === 16) return 34 + subStep * 4;
    if (bracketSize === 8) return 54 + subStep * 4;
    if (bracketSize === 4) return 64 + subStep * 2;
    return 45 + subStep * 2;
  }

  // Explicit numbered championship & consolation rounds
  const champRdMatch = r.match(/(?:champ\.?|championship)\s*(?:round|rd\.?)\s*(\d+)/i);
  if (champRdMatch) {
    return 10 + Math.min(Number(champRdMatch[1]), 6) * 6;
  }
  if (/(?:cons\.?|consi\.?|consolation)\s*(?:round|rd\.?)\s*2\b/i.test(r)) {
    return 46;
  }
  const consRdMatch = r.match(/(?:cons\.?|consolation|wrestleback)\s*(?:round|rd\.?)\s*(\d+)/i);
  if (consRdMatch) {
    return 13 + Math.min(Number(consRdMatch[1]), 6) * 6;
  }

  if (r === 'round 1' || r === 'rd 1') return 10;
  if (r === 'round 2' || r === 'rd 2') return 22;
  if (r.includes('quarter') && !r.includes('cons')) return 40;
  if (r.includes('quarter') && r.includes('cons')) return 44;
  if (r.includes('semi') && !r.includes('cons')) return 50;
  if (r.includes('cons. semi') || r.includes('consolation semi')) return 64;

  // Placement matches ordered by place (7th -> 5th -> 3rd -> 1st/Final)
  if (r.includes('7th')) return 70;
  if (r.includes('5th')) return 75;
  if (r.includes('3rd')) return 80;
  if (r.includes('2nd')) return 85;
  if (r.includes('1st') || r === 'final' || r === 'finals' || r.includes('championship match')) {
    return 90;
  }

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

  const otMatch = resText.match(/\b(SV-\d+|SV|TB-\d+|TB|UTB)\b/i);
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
  if (wt === 'F' || wt === 'FALL' || wt === 'PIN' || wt === 'VFA') {
    return {
      method: 'FALL',
      scoreDetail: timeStr ? `FALL ${timeStr}` : 'FALL',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (wt === 'TF' || wt === 'TECH' || wt === 'TF-1.5' || wt === 'VSU' || wt === 'VSU1') {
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
  if (wt === 'DEC' || wt === 'D' || wt === 'VPO' || wt === 'VPO1') {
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
  if (wt === 'FOR' || wt === 'FF' || wt === 'VFO') {
    return { method: 'FOR', scoreDetail: 'FOR', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (wt === 'DEF' || wt === 'INJ' || wt === 'VIN') {
    return {
      method: 'DEF',
      scoreDetail: timeStr ? `DEF ${timeStr}` : 'DEF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (wt === 'DQ' || wt === 'DSQ') {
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
      const outcome = parsedOutcome.method === 'BYE' ? 'BYE' : isWinnerSide ? 'W' : 'L';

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
        pts1: 0,
        pts2: 0,
        pts4: 0,
        pts5: 0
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
  const otMatch = s.match(/\b(SV-\d+|SV|TB-\d+|TB|UTB)\b/i);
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

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const wtMatch = line.match(/^(103|110|117|124|131|138|145|160|180|207)(?:\s*lbs?)?$/i);
    if (wtMatch) {
      currentWeight = wtMatch[1];
      continue;
    }

    const inlineWtMatch = line.match(
      /^(103|110|117|124|131|138|145|160|180|207)\s+(.+\s+(?:over|def\.?)\s+.+)$/i
    );
    const activeWt = inlineWtMatch ? inlineWtMatch[1] : currentWeight;
    const summaryText = inlineWtMatch ? inlineWtMatch[2].trim() : line;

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
        pts1: 0,
        pts2: 0,
        pts4: 0,
        pts5: 0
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
        pts1: 0,
        pts2: 0,
        pts4: 0,
        pts5: 0
      });
    };

    if (winMatches) buildSummarySideBout(true);
    if (loseMatches && parsedOutcome.method !== 'BYE') buildSummarySideBout(false);
  }

  if (!summaryLinesScanned) {
    return {
      error:
        'Could not detect any TrackWrestling Team Results lines (e.g., "Champ. Round 1 - Wrestler A (Gettysburg) over Wrestler B (Opponent) (Dec 9-4)").'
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
// 2B. TRACKWRESTLING DUAL PRINT SCORE SHEET PARSER
// ============================================================================
function extractScoringTelemetry(lines) {
  let pts1 = 0;
  let pts2 = 0;
  let pts4 = 0;
  let pts5 = 0;
  for (const line of lines) {
    const tokens = line.trim().split(/\s+/);
    for (const tok of tokens) {
      const m = tok.match(/^(?:Td|N|R|E|P|C|SW|\+)?([1245])$/i);
      if (m) {
        const val = Number(m[1]);
        if (val === 1) pts1++;
        else if (val === 2) pts2++;
        else if (val === 4) pts4++;
        else if (val === 5) pts5++;
      }
    }
  }
  return { pts1, pts2, pts4, pts5 };
}

function parsePeriodByPeriodSequence(scoringLines, gettIsTop) {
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
    const isPeriodBreak = allLineTokens.some((t) => /^(P2|Per\.?\s*2|2nd|Break)$/i.test(t));
    if (isPeriodBreak && periodHasActions && currentPeriod < 2) {
      currentPeriod++;
      periodHasActions = false;
    }

    const usTokens = gettIsTop ? leftTokens : rightTokens;
    const oppTokens = gettIsTop ? rightTokens : leftTokens;

    if (usTokens.length || oppTokens.length) {
      periods[currentPeriod - 1].us.push(...usTokens);
      periods[currentPeriod - 1].opp.push(...oppTokens);
      if (allLineTokens.some((t) => /^(?:Td|N|R|E|P|C|SW|\+)?[1245]$/i.test(t))) {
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

  if (/^(For\.?|VFO)$/i.test(s)) {
    return { method: 'FOR', scoreDetail: 'FOR', winnerScore: null, loserScore: null, durationSec: null };
  }
  if (/^(Fall|F|Pin|VFA)\b/i.test(s)) {
    return {
      method: 'FALL',
      scoreDetail: timeStr ? `FALL ${timeStr}` : 'FALL',
      winnerScore: null,
      loserScore: null,
      durationSec
    };
  }
  if (/^(TF|VSU1?)\b/i.test(s)) {
    const label = [scorePart, timeStr].filter(Boolean).join(' ');
    return {
      method: 'TF',
      scoreDetail: label ? `TF ${label}` : 'TF',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec
    };
  }
  if (/^(Dec|VPO1?)\b/i.test(s)) {
    return {
      method: 'DEC',
      scoreDetail: scorePart ? `DEC ${scorePart}` : 'DEC',
      winnerScore: wPts,
      loserScore: lPts,
      durationSec: null
    };
  }
  if (/^(Inj\.?|VIN)\b/i.test(s)) {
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
  if (/^(DQ|DSQ)\b/i.test(s)) {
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

  const weightHeaders = [];
  rawLines.forEach((line, idx) => {
    const trimmed = line.trim();
    const m = trimmed.match(/^(\*?)(103|110|117|124|131|138|145|160|180|207)$/);
    if (m) {
      weightHeaders.push({
        lineIdx: idx,
        isExhibition: m[1] === '*',
        weight: m[2]
      });
    }
  });

  if (!weightHeaders.length) {
    return {
      error:
        'Could not find any weight class headers (103–207 or *117/*145) in the pasted TrackWrestling Dual Score Sheet.'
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
      pts1: ourTelemetry.pts1,
      pts2: ourTelemetry.pts2,
      pts4: ourTelemetry.pts4,
      pts5: ourTelemetry.pts5,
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
// 2B-2. WOMEN'S DUAL TEAM SCORING & SECTION 3.21 TIEBREAKER
// ============================================================================
function computeWomensDualPointsForBout(bout) {
  const m = String(bout?.method || '').toUpperCase();
  if (['FALL', 'F', 'PIN', 'FOR', 'M-FOR', 'DEF', 'INJ', 'DQ'].includes(m)) {
    return { winPts: 5, losePts: 0 };
  }
  const loserPts = bout?.loserScore != null ? Number(bout.loserScore) : 0;
  if (m === 'TF') {
    return loserPts > 0 ? { winPts: 4, losePts: 1 } : { winPts: 4, losePts: 0 };
  }
  return loserPts > 0 ? { winPts: 3, losePts: 1 } : { winPts: 3, losePts: 0 };
}

function evaluateWomensDualTiebreaker(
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

  // 3.21.c: Total technical points scored in decisions and technical falls
  const pointDecisionMethods = new Set(['DEC', 'TF']);
  let totalUsPts = 0;
  let totalOppPts = 0;
  let usFiveMoveCount = 0;
  let oppFiveMoveCount = 0;
  let usFourMoveCount = 0;
  let oppFourMoveCount = 0;
  let usTwoMoveCount = 0;
  let oppTwoMoveCount = 0;
  let dualFirstTwoPlusSide = null;

  for (const b of bouts) {
    const m = String(b.method || '').toUpperCase();
    if (pointDecisionMethods.has(m) && b.winnerScore != null && b.loserScore != null) {
      if (b.result === 'W') {
        totalUsPts += Number(b.winnerScore) || 0;
        totalOppPts += Number(b.loserScore) || 0;
      } else {
        totalOppPts += Number(b.winnerScore) || 0;
        totalUsPts += Number(b.loserScore) || 0;
      }
    }

    const periods = Array.isArray(b.periodLog) ? b.periodLog : [];
    for (const p of periods) {
      for (const tok of p.us || []) {
        const moveMatch = tok.match(/^(?:Td|N|P|R|E|C|SW|\+)?([1245])$/i);
        const val = moveMatch ? Number(moveMatch[1]) : 0;
        if (val >= 2 && !dualFirstTwoPlusSide) dualFirstTwoPlusSide = 'us';
        if (val === 5) usFiveMoveCount++;
        else if (val === 4) usFourMoveCount++;
        else if (val === 2) usTwoMoveCount++;
      }
      for (const tok of p.opp || []) {
        const moveMatch = tok.match(/^(?:Td|N|P|R|E|C|SW|\+)?([1245])$/i);
        const val = moveMatch ? Number(moveMatch[1]) : 0;
        if (val >= 2 && !dualFirstTwoPlusSide) dualFirstTwoPlusSide = 'opp';
        if (val === 5) oppFiveMoveCount++;
        else if (val === 4) oppFourMoveCount++;
        else if (val === 2) oppTwoMoveCount++;
      }
    }
  }

  if (totalUsPts !== totalOppPts) {
    const usWon = totalUsPts > totalOppPts;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.c',
      criterionLabel: 'criterion 3.21.c (Total technical points in decisions & technical falls)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(totalUsPts, totalOppPts)}-${Math.min(totalUsPts, totalOppPts)})`
    };
  }

  // 3.21.d: Total number of 5-point moves
  if (usFiveMoveCount !== oppFiveMoveCount) {
    const usWon = usFiveMoveCount > oppFiveMoveCount;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.d',
      criterionLabel: 'criterion 3.21.d (Total number of 5-point moves)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(usFiveMoveCount, oppFiveMoveCount)}-${Math.min(usFiveMoveCount, oppFiveMoveCount)})`
    };
  }

  // 3.21.e: Total number of 4-point moves
  if (usFourMoveCount !== oppFourMoveCount) {
    const usWon = usFourMoveCount > oppFourMoveCount;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.e',
      criterionLabel: 'criterion 3.21.e (Total number of 4-point moves)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(usFourMoveCount, oppFourMoveCount)}-${Math.min(usFourMoveCount, oppFourMoveCount)})`
    };
  }

  // 3.21.f: Total number of 2-point moves
  if (usTwoMoveCount !== oppTwoMoveCount) {
    const usWon = usTwoMoveCount > oppTwoMoveCount;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.f',
      criterionLabel: 'criterion 3.21.f (Total number of 2-point moves)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.max(usTwoMoveCount, oppTwoMoveCount)}-${Math.min(usTwoMoveCount, oppTwoMoveCount)})`
    };
  }

  // 3.21.g: Least number of unsportsmanlike conduct calls
  const usUnsportsmanlike = Number(dedUs || 0);
  const oppUnsportsmanlike = Number(dedOpp || 0);
  if (usUnsportsmanlike !== oppUnsportsmanlike) {
    const usWon = usUnsportsmanlike < oppUnsportsmanlike;
    return {
      winner: usWon ? 'us' : 'opp',
      criterionCode: '3.21.g',
      criterionLabel: 'criterion 3.21.g (Least unsportsmanlike conduct calls)',
      detail: `${usWon ? 'Gettysburg' : oppLabel} (${Math.min(usUnsportsmanlike, oppUnsportsmanlike)}-${Math.max(usUnsportsmanlike, oppUnsportsmanlike)})`
    };
  }

  // 3.21.h: First 2+ point move scored in the dual meet
  const usWonFirst = dualFirstTwoPlusSide !== 'opp';
  return {
    winner: usWonFirst ? 'us' : 'opp',
    criterionCode: '3.21.h',
    criterionLabel: 'criterion 3.21.h (First 2+ point move scored in the dual meet)',
    detail: usWonFirst ? 'Gettysburg' : oppLabel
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

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/(?:\t|\s{2,})\d+\s+\d+\s*$/, '').trim();
    const wtMatch = line.match(
      /^(\*?)(103|110|117|124|131|138|145|160|180|207)\s*[:\-–\.]?\s+(.+)$/
    );
    if (!wtMatch) continue;

    const isExhibition = wtMatch[1] === '*';
    const weight = wtMatch[2];
    const rest = wtMatch[3].trim();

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
        pts1: 0,
        pts2: 0,
        pts4: 0,
        pts5: 0,
        periodLog: []
      });
      continue;
    }

    const verbRegex =
      /^(.+?)(?:\s*\(([^()]+)\))?\s+(pinned|fall|vfa|tech\.?\s*fall|tf|vsu1?|dec\.?|decision|vpo1?|def\.?|over|inj\.?\s*def\.?|vin|medical\s+forfeit|m\.?\s*for\.?|forfeit|for\.?|vfo|dq|dsq)\s+(.+?)(?:\s*\(([^()]+)\))?(?:(?:\s*[,;\-–]\s*|\s+\()([^()]+)\)?)?$/i;
    const m = rest.match(verbRegex);
    if (!m) continue;

    const winName = m[1].trim();
    const winCode = (m[2] || '').trim();
    const rawVerb = m[3].trim().toLowerCase();
    const loseName = m[4].trim();
    const loseCode = (m[5] || '').trim();
    const tailDetail = (m[6] || '').trim();

    let method = 'DEC';
    if (rawVerb.startsWith('pin') || rawVerb === 'fall' || rawVerb === 'vfa') method = 'FALL';
    else if (rawVerb.startsWith('tech') || rawVerb === 'tf' || rawVerb.startsWith('vsu')) method = 'TF';
    else if (rawVerb.startsWith('inj') || rawVerb === 'vin') method = 'INJ';
    else if (rawVerb.startsWith('m.') || rawVerb.startsWith('medical')) method = 'M-FOR';
    else if (rawVerb.startsWith('for') || rawVerb === 'vfo') method = 'FOR';
    else if (rawVerb === 'dq' || rawVerb === 'dsq') method = 'DQ';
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

    let scoreDetail = method;
    if (method === 'FALL') scoreDetail = timeStr ? `FALL ${timeStr}` : 'FALL';
    else if (method === 'TF') {
      const lbl = [scorePart, timeStr].filter(Boolean).join(' ');
      scoreDetail = lbl ? `TF ${lbl}` : 'TF';
    } else if (method === 'DEC') scoreDetail = scorePart ? `DEC ${scorePart}` : 'DEC';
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

    const ptsPair = computeWomensDualPointsForBout({
      method,
      winnerScore: wPts,
      loserScore: lPts
    });
    const ptsFor = isExhibition ? 0 : usWon ? ptsPair.winPts : ptsPair.losePts;
    const ptsAgainst = isExhibition ? 0 : usWon ? ptsPair.losePts : ptsPair.winPts;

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
      pts1: 0,
      pts2: 0,
      pts4: 0,
      pts5: 0,
      periodLog: []
    });
  }

  if (!parsedBouts.length) {
    return {
      error:
        'Could not parse any dual bouts. Paste either a TrackWrestling Print Score Sheet OR box score lines (e.g., "103: Wrestler Name (GC) dec. Opponent Name (OPP), 6-2").'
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
  const top = { pts1: 0, pts2: 0, pts4: 0, pts5: 0 };
  const bot = { pts1: 0, pts2: 0, pts4: 0, pts5: 0 };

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
        const m = tok.match(/^(?:Td|N|R|E|P|C|SW|\+)?([1245])$/i);
        if (m) {
          const val = Number(m[1]);
          if (val === 1) target.pts1++;
          else if (val === 2) target.pts2++;
          else if (val === 4) target.pts4++;
          else if (val === 5) target.pts5++;
        }
      }
    });
  }

  return { top, bot };
}

function parseTrackTournamentScoreSheet(rawText, { allRoster = [], existingEventBouts = [] }) {
  const rawLines = String(rawText || '')
    .replace(/\r/g, '')
    .split('\n');

  const weightHeaders = [];
  rawLines.forEach((line, idx) => {
    const m = line.trim().match(/^(103|110|117|124|131|138|145|160|180|207)$/);
    if (m) {
      weightHeaders.push({ lineIdx: idx, weight: m[1] });
    }
  });

  if (!weightHeaders.length) {
    return {
      error:
        'Could not find any weight class headers (103–207) in the pasted TrackWrestling Tournament Print Score Sheet.'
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
      const totalActions = sideStats.pts1 + sideStats.pts2 + sideStats.pts4 + sideStats.pts5;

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
        pts1: totalActions > 0 ? sideStats.pts1 : defaultOutcome === 'W' ? flatTelemetry.pts1 : 0,
        pts2: totalActions > 0 ? sideStats.pts2 : defaultOutcome === 'W' ? flatTelemetry.pts2 : 0,
        pts4: totalActions > 0 ? sideStats.pts4 : defaultOutcome === 'W' ? flatTelemetry.pts4 : 0,
        pts5: totalActions > 0 ? sideStats.pts5 : defaultOutcome === 'W' ? flatTelemetry.pts5 : 0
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
// 3. MAIN WOMEN'S WRESTLING COMMAND CENTER APP (DEFAULT EXPORT)
// ============================================================================
export default function App() {
  const [user, setUser] = useState(null);
  const [cloudStatus, setCloudStatus] = useState('local');
  const [cloudSourceDetail, setCloudSourceDetail] = useState(
    'Local browser storage active (wwrest-records)'
  );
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
  const [recordJumpRequest, setRecordJumpRequest] = useState(null);
  const [statusBanner, setStatusBanner] = useState('');

  /**
   * Synchronizes seasons, roster, competitions, event series, and bouts from Firestore
   * with an 8-second timeout race so 'Syncing...' never hangs indefinitely.
   */
  async function fetchFromFirebase(forcePull = false) {
    setLoading(true);
    setCloudStatus('syncing');
    const withTimeout = (promise, label, ms = 8000) =>
      Promise.race([
        promise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
        )
      ]);

    try {
      await withTimeout(signInAnonymously(auth), 'Anonymous auth');

      const [seasonSnap, rosterSnap, compSnap, eventsSnap, boutsSnap] = await withTimeout(
        Promise.all([
          getDocs(collection(db, SEASONS_COLLECTION)),
          getDocs(collection(db, ROSTER_COLLECTION)),
          getDocs(collection(db, COMP_COLLECTION)),
          getDocs(collection(db, EVENTS_COLLECTION)),
          getDocs(collection(db, BOUTS_COLLECTION))
        ]),
        'Firestore read'
      );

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

      if (
        forcePull ||
        loadedRoster.length > 0 ||
        loadedComps.length > 0 ||
        loadedBouts.length > 0
      ) {
        setSeasons(loadedSeasons);
        setRoster(loadedRoster);
        setCompetitions(loadedComps);
        setEventSeries(loadedEvents);
        setBouts(loadedBouts);

        writeLocalJson(LS_KEYS.seasons, loadedSeasons);
        writeLocalJson(LS_KEYS.roster, loadedRoster);
        writeLocalJson(LS_KEYS.comps, loadedComps);
        writeLocalJson(LS_KEYS.events, loadedEvents);
        writeLocalJson(LS_KEYS.bouts, loadedBouts);
      }

      setCloudStatus('synced');
      setCloudSourceDetail(
        `Connected to wwrest-records (${loadedRoster.length} athletes, ${loadedComps.length} events, ${loadedBouts.length} bouts)`
      );
    } catch (err) {
      console.warn('[wwrest] Firestore sync fallback to local storage:', err?.message);
      setCloudStatus('local');
      setCloudSourceDetail(`Local storage active (${err?.message || 'Firestore offline'})`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setUser(u || null));
    fetchFromFirebase(false);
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
    writeLocalJson(LS_KEYS.roster, next);
    try {
      await safeSetDoc(ROSTER_COLLECTION, id, payload);
      setCloudStatus('synced');
      setStatusBanner(`Saved ${payload.name} to ${selectedSeason} roster.`);
    } catch (err) {
      console.error('[wwrest] Roster save error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'write failed'}`);
    }
  }

  async function commitParsedRosterRows(rowsToCommit) {
    if (!rowsToCommit.length) return;
    const map = new Map(roster.map((r) => [r.id, r]));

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
    }

    const nextRoster = Array.from(map.values());
    setRoster(nextRoster);
    writeLocalJson(LS_KEYS.roster, nextRoster);

    try {
      await safeBatchCommit((batch, dbRef) => {
        for (const row of rowsToCommit) {
          const targetId = row.linkToAthleteId || slugifyId('wrestler', row.name);
          const updated = map.get(targetId);
          if (updated) {
            batch.set(doc(dbRef, ROSTER_COLLECTION, targetId), updated, { merge: true });
          }
        }
      });
      setCloudStatus('synced');
      setStatusBanner(`Saved ${rowsToCommit.length} roster entries into ${selectedSeason}.`);
    } catch (err) {
      console.error('[wwrest] Bulk roster commit error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'batch failed'}`);
    }
  }

  async function carryOverReturningWrestlers(selectedIds, bumpClassYear = true) {
    if (!selectedIds.length) return;
    const map = new Map(roster.map((r) => [r.id, r]));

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
    }

    const nextRoster = Array.from(map.values());
    setRoster(nextRoster);
    writeLocalJson(LS_KEYS.roster, nextRoster);

    try {
      await safeBatchCommit((batch, dbRef) => {
        for (const id of selectedIds) {
          const updated = map.get(id);
          if (updated) {
            batch.set(doc(dbRef, ROSTER_COLLECTION, id), updated, { merge: true });
          }
        }
      });
      setCloudStatus('synced');
      setStatusBanner(`Carried over ${selectedIds.length} returning wrestlers to ${selectedSeason}.`);
    } catch (err) {
      console.error('[wwrest] Carry-over error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'batch failed'}`);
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
    writeLocalJson(LS_KEYS.roster, nextRoster);

    try {
      await safeBatchCommit((batch, dbRef) => {
        batch.set(doc(dbRef, ROSTER_COLLECTION, primaryId), merged, { merge: true });
        batch.delete(doc(dbRef, ROSTER_COLLECTION, duplicateId));
      });
      setCloudStatus('synced');
      setStatusBanner(`Merged "${dup.name}" into "${primary.name}".`);
    } catch (err) {
      console.error('[wwrest] Merge athlete error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'merge failed'}`);
    }
  }

  async function deleteRosterItem(id) {
    const next = roster.filter((r) => r.id !== id);
    setRoster(next);
    writeLocalJson(LS_KEYS.roster, next);
    try {
      await safeDeleteDoc(ROSTER_COLLECTION, id);
      setCloudStatus('synced');
    } catch (err) {
      console.error('[wwrest] Delete roster error:', err);
      setCloudStatus('local');
      setStatusBanner(`Deleted locally only — Firestore error: ${err?.message || 'delete failed'}`);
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
        writeLocalJson(LS_KEYS.events, nextSeriesList);
        try {
          await safeSetDoc(EVENTS_COLLECTION, existing.id, updatedSeries);
        } catch (err) {
          console.error('[wwrest] Series update error:', err);
        }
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
    writeLocalJson(LS_KEYS.events, nextSeriesList);
    try {
      await safeSetDoc(EVENTS_COLLECTION, id, created);
    } catch (err) {
      console.error('[wwrest] Series create error:', err);
    }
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
    writeLocalJson(LS_KEYS.comps, next);
    try {
      await safeSetDoc(COMP_COLLECTION, id, payload);
      setCloudStatus('synced');
      setStatusBanner(`Saved "${payload.name}" (Series: ${series.title}).`);
    } catch (err) {
      console.error('[wwrest] Competition save error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'write failed'}`);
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
    reordered.forEach((item, i) => {
      updatedMap.set(item.id, { ...item, eventOrder: i + 1 });
    });

    const nextComps = competitions
      .map((c) => updatedMap.get(c.id) || c)
      .sort(compareEventsChronological);
    const nextBouts = bouts.map((b) =>
      updatedMap.has(b.competitionId)
        ? { ...b, eventOrder: updatedMap.get(b.competitionId).eventOrder }
        : b
    );

    setCompetitions(nextComps);
    setBouts(nextBouts);
    writeLocalJson(LS_KEYS.comps, nextComps);
    writeLocalJson(LS_KEYS.bouts, nextBouts);

    try {
      await safeBatchCommit((batch, dbRef) => {
        reordered.forEach((item, i) => {
          batch.set(doc(dbRef, COMP_COLLECTION, item.id), { eventOrder: i + 1 }, { merge: true });
        });
        bouts.forEach((b) => {
          if (updatedMap.has(b.competitionId)) {
            batch.set(
              doc(dbRef, BOUTS_COLLECTION, b.id),
              { eventOrder: updatedMap.get(b.competitionId).eventOrder },
              { merge: true }
            );
          }
        });
      });
      setCloudStatus('synced');
      setStatusBanner(`Updated same-day event order for ${target.date || 'TBD'}.`);
    } catch (err) {
      console.error('[wwrest] Reorder error:', err);
      setCloudStatus('local');
      setStatusBanner(`Updated locally only — Firestore error: ${err?.message || 'reorder failed'}`);
    }
  }

  async function commitBulkScheduleRows(rowsToCommit) {
    if (!rowsToCommit.length) return;
    const seriesMap = new Map(eventSeries.map((s) => [s.id, s]));
    const compMap = new Map(competitions.map((c) => [c.id, c]));
    const dayCounters = new Map();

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
    }

    const nextSeries = Array.from(seriesMap.values()).sort((a, b) =>
      String(a.title || '').localeCompare(String(b.title || ''))
    );
    const nextComps = Array.from(compMap.values()).sort(compareEventsChronological);

    setEventSeries(nextSeries);
    setCompetitions(nextComps);
    writeLocalJson(LS_KEYS.events, nextSeries);
    writeLocalJson(LS_KEYS.comps, nextComps);

    try {
      await safeBatchCommit((batch, dbRef) => {
        nextSeries.forEach((s) => batch.set(doc(dbRef, EVENTS_COLLECTION, s.id), s, { merge: true }));
        nextComps.forEach((c) => batch.set(doc(dbRef, COMP_COLLECTION, c.id), c, { merge: true }));
      });
      setCloudStatus('synced');
      setStatusBanner(`Imported ${rowsToCommit.length} schedule events into ${selectedSeason}.`);
    } catch (err) {
      console.error('[wwrest] Bulk schedule error:', err);
      setCloudStatus('local');
      setStatusBanner(`Imported locally only — Firestore error: ${err?.message || 'batch failed'}`);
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

    const updatedComps = competitions.map((c) =>
      c.canonicalEventId !== duplicateId
        ? c
        : {
            ...c,
            canonicalEventId: primary.id,
            canonicalEventTitle: primary.title
          }
    );

    const nextSeries = [...eventSeries.filter((s) => s.id !== primaryId && s.id !== duplicateId), merged].sort(
      (a, b) => String(a.title || '').localeCompare(String(b.title || ''))
    );

    setEventSeries(nextSeries);
    setCompetitions(updatedComps);
    writeLocalJson(LS_KEYS.events, nextSeries);
    writeLocalJson(LS_KEYS.comps, updatedComps);

    try {
      await safeBatchCommit((batch, dbRef) => {
        batch.set(doc(dbRef, EVENTS_COLLECTION, primaryId), merged, { merge: true });
        batch.delete(doc(dbRef, EVENTS_COLLECTION, duplicateId));
        updatedComps.forEach((c) => {
          if (c.canonicalEventId === primaryId) {
            batch.set(doc(dbRef, COMP_COLLECTION, c.id), c, { merge: true });
          }
        });
      });
      setCloudStatus('synced');
      setStatusBanner(`Merged event series "${dup.title}" into "${primary.title}".`);
    } catch (err) {
      console.error('[wwrest] Merge series error:', err);
      setCloudStatus('local');
      setStatusBanner(`Merged locally only — Firestore error: ${err?.message || 'merge failed'}`);
    }
  }

  async function deleteCompetitionItem(id) {
    const next = competitions.filter((c) => c.id !== id);
    setCompetitions(next);
    writeLocalJson(LS_KEYS.comps, next);
    try {
      await safeDeleteDoc(COMP_COLLECTION, id);
      setCloudStatus('synced');
    } catch (err) {
      console.error('[wwrest] Delete competition error:', err);
      setCloudStatus('local');
      setStatusBanner(`Deleted locally only — Firestore error: ${err?.message || 'delete failed'}`);
    }
  }

  async function persistSeasonItem(seasonObj) {
    const id = seasonObj.seasonId.trim();
    if (!id) return;
    const payload = {
      seasonId: id,
      label: seasonObj.label?.trim() || id,
      tdPoints: Number(seasonObj.tdPoints) === 3 ? 3 : 2,
      weightClasses: seasonObj.weightClasses || WEIGHT_CLASSES,
      isActive: Boolean(seasonObj.isActive)
    };
    const next = [...seasons.filter((s) => s.seasonId !== id), payload].sort((a, b) =>
      (b.seasonId || '').localeCompare(a.seasonId || '')
    );
    setSeasons(next);
    writeLocalJson(LS_KEYS.seasons, next);
    try {
      await safeSetDoc(SEASONS_COLLECTION, id, payload);
      setCloudStatus('synced');
      setStatusBanner(`Saved season ${payload.label}.`);
    } catch (err) {
      console.error('[wwrest] Season save error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'write failed'}`);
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

    const createdBouts = parsedBouts.map((b, idx) => ({
      id: `bout_${competition.id}_${b.weight}_${b.athleteId}_${idx + 1}`,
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
      pts1: b.pts1 || 0,
      pts2: b.pts2 || 0,
      pts4: b.pts4 || 0,
      pts5: b.pts5 || 0,
      periodLog: Array.isArray(b.periodLog) ? b.periodLog : []
    }));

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

    const nextBouts = [
      ...bouts.filter((b) => !(b.competitionId === competition.id && b.source === 'flo_csv')),
      ...createdBouts
    ];
    const nextComps = [...competitions.filter((c) => c.id !== competition.id), updatedComp].sort(
      compareEventsChronological
    );

    setBouts(nextBouts);
    setCompetitions(nextComps);
    writeLocalJson(LS_KEYS.bouts, nextBouts);
    writeLocalJson(LS_KEYS.comps, nextComps);

    try {
      await safeBatchCommit((batch, dbRef) => {
        priorForEvent.forEach((old) => batch.delete(doc(dbRef, BOUTS_COLLECTION, old.id)));
        createdBouts.forEach((docObj) =>
          batch.set(doc(dbRef, BOUTS_COLLECTION, docObj.id), docObj, { merge: true })
        );
        batch.set(doc(dbRef, COMP_COLLECTION, competition.id), updatedComp, { merge: true });
      });
      setCloudStatus('synced');
      setStatusBanner(
        `Saved ${createdBouts.length} tournament bouts for ${competition.name}.`
      );
    } catch (err) {
      console.error('[wwrest] Tournament bouts save error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'batch failed'}`);
    }
  }

  // --- Phase 2C: Enrich Existing Tournament Bouts with TrackWrestling Score Sheet Telemetry ---
  async function enrichTournamentBoutsWithTrack({ competition, matchedPairs }) {
    const validPairs = matchedPairs.filter((p) => p.matchedBout);
    if (!validPairs.length) return;

    const updatesById = new Map();
    for (const pair of validPairs) {
      updatesById.set(pair.matchedBout.id, {
        ...pair.matchedBout,
        pts1: pair.pts1 || 0,
        pts2: pair.pts2 || 0,
        pts4: pair.pts4 || 0,
        pts5: pair.pts5 || 0,
        trackEnriched: true
      });
    }

    const updatedComp = {
      ...competition,
      trackTourneyEnriched: true
    };

    const nextBouts = bouts.map((b) => updatesById.get(b.id) || b);
    const nextComps = [...competitions.filter((c) => c.id !== competition.id), updatedComp].sort(
      compareEventsChronological
    );

    setBouts(nextBouts);
    setCompetitions(nextComps);
    writeLocalJson(LS_KEYS.bouts, nextBouts);
    writeLocalJson(LS_KEYS.comps, nextComps);

    try {
      await safeBatchCommit((batch, dbRef) => {
        updatesById.forEach((docObj, id) =>
          batch.set(doc(dbRef, BOUTS_COLLECTION, id), docObj, { merge: true })
        );
        batch.set(doc(dbRef, COMP_COLLECTION, competition.id), updatedComp, { merge: true });
      });
      setCloudStatus('synced');
      setStatusBanner(
        `Merged TrackWrestling scoring telemetry onto ${validPairs.length} bouts in ${competition.name}.`
      );
    } catch (err) {
      console.error('[wwrest] Enrich telemetry error:', err);
      setCloudStatus('local');
      setStatusBanner(`Merged locally only — Firestore error: ${err?.message || 'batch failed'}`);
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

    const createdBouts = parsedBouts.map((b, idx) => ({
      id: `bout_${competition.id}_${b.isExhibition ? 'exh_' : ''}${b.weight}_${idx + 1}`,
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
      pts1: b.pts1 || 0,
      pts2: b.pts2 || 0,
      pts4: b.pts4 || 0,
      pts5: b.pts5 || 0,
      periodLog: Array.isArray(b.periodLog) ? b.periodLog : []
    }));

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

    const nextBouts = [
      ...bouts.filter((b) => b.competitionId !== competition.id),
      ...createdBouts
    ];
    const nextComps = [...competitions.filter((c) => c.id !== competition.id), updatedComp].sort(
      compareEventsChronological
    );

    setBouts(nextBouts);
    setCompetitions(nextComps);
    writeLocalJson(LS_KEYS.bouts, nextBouts);
    writeLocalJson(LS_KEYS.comps, nextComps);

    try {
      await safeBatchCommit((batch, dbRef) => {
        priorForDual.forEach((old) => batch.delete(doc(dbRef, BOUTS_COLLECTION, old.id)));
        createdBouts.forEach((docObj) =>
          batch.set(doc(dbRef, BOUTS_COLLECTION, docObj.id), docObj, { merge: true })
        );
        batch.set(doc(dbRef, COMP_COLLECTION, competition.id), updatedComp, { merge: true });
      });
      setCloudStatus('synced');
      setStatusBanner(
        `Saved ${createdBouts.length} dual bouts (${teamScoreUs}-${teamScoreOpp}) for ${competition.name}.`
      );
    } catch (err) {
      console.error('[wwrest] Dual bouts save error:', err);
      setCloudStatus('local');
      setStatusBanner(`Saved locally only — Firestore error: ${err?.message || 'batch failed'}`);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* =================================================================== */}
      {/* TOP GLOBAL HEADER (DEEP PLUM / AUBERGINE PALETTE)                   */}
      {/* =================================================================== */}
      <header className="bg-purple-950 text-white border-b border-purple-900 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div
            onClick={() => setActivePillar('home')}
            className="flex items-center gap-3 cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-600 to-amber-500 flex items-center justify-center shadow-lg shadow-purple-950/60">
              {renderLucideIcon(Swords, 'w-5 h-5 text-white')}
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight leading-tight group-hover:text-fuchsia-300 transition">
                Gettysburg Women&apos;s Wrestling Command Center
              </h1>
              <p className="text-[11px] text-purple-200/80 hidden sm:block">
                Program History and Records
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Wrestler Quick Search */}
            <div className="relative hidden md:block w-52">
              <label htmlFor="global-wrestler-search" className="sr-only">
                Search wrestler
              </label>
              <span className="pointer-events-none absolute left-2.5 top-2 text-purple-300/75">
                {renderLucideIcon(Search, 'h-3.5 w-3.5')}
              </span>
              <input
                id="global-wrestler-search"
                name="globalWrestlerSearch"
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search wrestler..."
                className="w-full rounded-lg border border-purple-800 bg-purple-900/70 py-1.5 pl-8 pr-3 text-xs text-white placeholder-purple-300/75 focus:border-fuchsia-300 focus:bg-purple-900 focus:outline-none"
              />
              {globalSearchResults.length > 0 && (
                <div className="absolute right-0 z-40 mt-1 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl">
                  {globalSearchResults.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setRecordJumpRequest({ athleteId: a.id, nonce: Date.now() });
                        setActivePillar('records');
                        setGlobalSearch('');
                      }}
                      className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs last:border-none hover:bg-purple-50"
                    >
                      <div>
                        <div className="font-bold text-purple-950">{a.name}</div>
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

            {/* Cloud / Local Sync Status Button */}
            <button
              type="button"
              onClick={() => fetchFromFirebase(true)}
              disabled={loading}
              title={`${cloudSourceDetail}${user?.uid ? ` • UID: ${user.uid}` : ''}`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                cloudStatus === 'synced'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                  : cloudStatus === 'syncing'
                  ? 'bg-purple-900 text-purple-200 border-purple-800'
                  : 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-400/30 hover:bg-fuchsia-500/25'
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
                  {renderLucideIcon(RefreshCw, 'w-3.5 h-3.5 animate-spin text-amber-400')}
                  <span>Syncing...</span>
                </>
              ) : (
                <>
                  {renderLucideIcon(CloudOff, 'w-3.5 h-3.5 text-fuchsia-300')}
                  <span>
                    Local ({roster.length} / {bouts.length})
                  </span>
                </>
              )}
            </button>

            {/* Return to Landing Button */}
            {activePillar !== 'home' && (
              <button
                type="button"
                onClick={() => setActivePillar('home')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-purple-900 hover:bg-purple-800 text-purple-100 border border-purple-800 transition cursor-pointer"
              >
                {renderLucideIcon(Home, 'w-4 h-4 text-amber-400')}
                <span>Command Hub</span>
              </button>
            )}
          </div>
        </div>

        {/* PILLAR NAVIGATION SUB-BAR */}
        {activePillar !== 'home' && (
          <div className="bg-black/30 border-t border-purple-900/80 overflow-x-auto">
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
                  activeClass: 'bg-amber-400 text-slate-950 shadow-sm'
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
                  activeClass: 'bg-fuchsia-600 text-white shadow-sm'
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
                        : 'text-purple-200/80 hover:text-white hover:bg-purple-900/70'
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
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between text-xs font-medium text-amber-950">
            <span className="inline-flex items-center gap-1.5">
              {renderLucideIcon(CheckCircle2, 'h-4 w-4 text-amber-700')}
              {statusBanner}
            </span>
            <button
              type="button"
              onClick={() => setStatusBanner('')}
              className="text-amber-800 hover:text-amber-950 p-0.5 cursor-pointer"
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
                <h3 className="text-base font-extrabold text-purple-950">{inspectedAthlete.name}</h3>
                <p className="text-xs text-slate-500">
                  {inspectedAthlete.weight ? `${inspectedAthlete.weight} lbs` : 'Unassigned'} &bull;{' '}
                  {inspectedAthlete.classYear || 'Class N/A'}{' '}
                  {inspectedAthlete.height ? `• ${inspectedAthlete.height}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedAthlete(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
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
                <strong>Seasons &amp; Weights:</strong>{' '}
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
            initialJumpRequest={recordJumpRequest}
            onClearJumpRequest={() => setRecordJumpRequest(null)}
          />
        )}
      </main>

      {/* LANDING PAGE FOOTER WITH COMMAND HUBS LINK */}
      {activePillar === 'home' && (
        <footer className="border-t border-slate-200 bg-white mt-auto">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <span>
              Gettysburg College Women&apos;s Wrestling Command Center &bull; 103–207 lbs &bull;
              wwrest-records
            </span>
            <a
              href="https://www.bulletscheduling.online"
              className="inline-flex items-center gap-1.5 font-bold text-purple-900 hover:text-purple-700 transition"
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
      subtitle: '8-Field Roster, Cross-Season Matching & Canonical Events',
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
      subtitle: 'TrackWrestling Dual Print Sheet + FloWrestling CSV Parser',
      description:
        'Paste TrackWrestling Dual Print Score Sheets (including * exhibition matches) or upload FloWrestling tournament CSV exports into master_bouts.',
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
        'Generate enhanced women’s dual box scores with expandable Period 1–2 scoring logs and summary tables for gettysburgsports.com.',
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
        'Compile one-step season and career statistical tables with expandable bout-by-bout logs, bonus-point rates, and fastest pin leaderboards.',
      icon: Layers,
      metric: `${seasonBouts.length} Season Bouts`,
      actionLabel: 'Open Season & Career Stats'
    },
    {
      id: 'records',
      step: 'PILLAR 5',
      title: 'Record Book & Bout History',
      subtitle: 'All-Time Leaderboards & Weight-Class Filterable History',
      description:
        'Explore career and single-season leaderboards filterable by women’s weight class (103–207), longest win streaks, fastest pins, and bout histories.',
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
            <label
              htmlFor="landing-season-select"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              Active Season View
            </label>
            <select
              id="landing-season-select"
              name="landingSeasonSelect"
              aria-label="Select Season"
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="mt-1 bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 text-sm font-extrabold text-purple-950 focus:outline-none focus:ring-2 focus:ring-purple-800"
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
            <div className="text-xl font-black text-purple-900">
              {dualStats.w}-{dualStats.l}{' '}
              <span className="text-xs font-semibold text-slate-500">
                (CC {dualStats.ccW}-{dualStats.ccL})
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
            className="inline-flex items-center gap-1.5 bg-purple-900 hover:bg-purple-800 text-white text-xs font-bold px-3.5 py-2 rounded-md transition cursor-pointer"
          >
            {renderLucideIcon(Users, 'h-3.5 w-3.5')}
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
            className="bg-white rounded-xl border border-slate-200 hover:border-purple-800 shadow-sm hover:shadow-md transition cursor-pointer flex flex-col justify-between overflow-hidden group"
          >
            <div>
              <div className="bg-purple-950 text-white px-5 py-3.5 border-b-2 border-amber-400 flex items-center justify-between">
                <span className="text-[11px] font-extrabold tracking-wider text-fuchsia-300">
                  {p.step}
                </span>
              </div>

              <div className="p-5 space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-lg bg-purple-50 border border-purple-200 text-purple-900 flex items-center justify-center shrink-0">
                    {renderLucideIcon(p.icon, 'h-5 w-5')}
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900 group-hover:text-purple-900 transition">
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
              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-purple-900 group-hover:translate-x-0.5 transition">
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
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getInlinePlaceBadgeHtml(placeStr) {
  if (!placeStr) return '';
  const p = String(placeStr).toLowerCase();
  let bg = '#fae8ff';
  let fg = '#4a044e';
  let border = '#e879f9';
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
      <td style="padding:6px 10px;font-family:monospace;font-weight:700;color:#3b0764;white-space:nowrap;">${escapeHtml(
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
    <tr style="background:#3b0764;color:#ffffff;">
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
    (tokens || []).map((t) => {
      const m = t.match(/^(?:Td|N|R|E|P|C|SW|\+)?([1245])$/i);
      return m ? `+${m[1]}` : t;
    });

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
    const endPeriod =
      periods[1] && periods[1].us.length === 0 && periods[1].opp.length === 0 ? 1 : 2;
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
        ? b.periodLog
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
          <th style="padding:4px 8px;text-align:left;">Period 1</th>
          <th style="padding:4px 8px;text-align:left;">Period 2</th>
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
          <td style="padding:5px 8px;text-align:center;font-family:monospace;font-weight:800;color:#3b0764;">${usFinal}</td>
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
      <td style="padding:7px 6px 7px 10px;width:24px;text-align:center;color:#3b0764;font-size:11px;">${
        isForfeit ? '' : '&#9662;'
      }</td>
      <td style="padding:7px 10px;font-weight:800;color:#3b0764;white-space:nowrap;">${escapeHtml(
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
      <td style="padding:7px 10px;font-family:monospace;font-weight:700;color:#3b0764;white-space:nowrap;">${escapeHtml(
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
      <td style="padding:7px 6px 7px 10px;width:24px;text-align:center;color:#92400e;font-size:11px;">${
        isForfeit ? '' : '&#9662;'
      }</td>
      <td style="padding:7px 10px;font-weight:800;color:#92400e;width:64px;">*${escapeHtml(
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
      <td style="padding:7px 10px;font-family:monospace;font-weight:700;color:#3b0764;width:130px;">${escapeHtml(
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
    ? { name: oppName, code: oppCode, score: oppScore, logoHtml: oppLogoHtml }
    : { name: 'Gettysburg', code: 'GC', score: usScore, logoHtml: gettLogoHtml };
  const rightTeam = gettIsHome
    ? { name: 'Gettysburg', code: 'GC', score: usScore, logoHtml: gettLogoHtml }
    : { name: oppName, code: oppCode, score: oppScore, logoHtml: oppLogoHtml };

  const formattedDate = formatDisplayDateMDY(comp.date);
  const metaLine = [formattedDate, comp.venue].filter(Boolean).join(' • ');

  return `<div style="font-family:Arial,sans-serif;max-width:860px;">
  ${
    metaLine
      ? `<div style="margin-bottom:10px;padding:9px 14px;background:#f1f5f9;border:1px solid #cbd5e1;border-left:4px solid #3b0764;border-radius:6px;font-size:15px;font-weight:800;color:#0f172a;">${escapeHtml(
          metaLine
        )}</div>`
      : ''
  }
  <table style="width:100%;border-collapse:collapse;margin-bottom:10px;border:1px solid #cbd5e1;background:#ffffff;">
    <tr>
      <td style="width:50%;padding:12px;text-align:center;border-right:1px solid #cbd5e1;">
        ${leftTeam.logoHtml}
        <div style="font-weight:800;font-size:14px;color:#0f172a;">${escapeHtml(
          leftTeam.name
        )} (${escapeHtml(leftTeam.code)})</div>
        <div style="font-size:28px;font-weight:900;color:#3b0764;margin-top:4px;">${leftTeam.score}</div>
      </td>
      <td style="width:50%;padding:12px;text-align:center;">
        ${rightTeam.logoHtml}
        <div style="font-weight:800;font-size:14px;color:#0f172a;">${escapeHtml(
          rightTeam.name
        )} (${escapeHtml(rightTeam.code)})</div>
        <div style="font-size:28px;font-weight:900;color:#3b0764;margin-top:4px;">${rightTeam.score}</div>
      </td>
    </tr>
  </table>
  <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #cbd5e1;">
    <thead>
      <tr style="background:#1e293b;color:#ffffff;font-size:11px;text-transform:uppercase;">
        <th style="padding:7px 6px;"></th>
        <th style="padding:7px 10px;text-align:left;">Wt.</th>
        <th style="padding:7px 10px;text-align:left;">Result</th>
        <th style="padding:7px 10px;text-align:left;">Decision</th>
        <th style="padding:7px 10px;text-align:center;">${escapeHtml(leftTeam.code)}</th>
        <th style="padding:7px 10px;text-align:center;">${escapeHtml(rightTeam.code)}</th>
      </tr>
    </thead>
    <tbody>
${varsityRowsHtml}
    </tbody>
  </table>
  ${
    tbWinner
      ? `<div style="margin-top:6px;padding:6px 10px;background:#faf5ff;border:1px solid #e9d5ff;border-radius:4px;font-size:12px;font-weight:700;color:#3b0764;">* ${escapeHtml(
          tbWinner === 'us'
            ? `Gettysburg ${usScore}, ${oppName} ${oppScore}`
            : `${oppName} ${oppScore}, Gettysburg ${usScore}`
        )}, ${escapeHtml(comp.tiebreakerCriterion || 'criterion 3.21')} (+1 team point awarded)</div>`
      : ''
  }
${exhSectionHtml}
</div>`;
}

function EventBoxScoresSection({
  seasons,
  selectedSeason,
  setSelectedSeason,
  seasonComps,
  allBouts,
  onNotify
}) {
  const [selectedCompId, setSelectedCompId] = useState('');
  const [expandedBoutIds, setExpandedBoutIds] = useState({});
  const [showBrandConfig, setShowBrandConfig] = useState(false);
  const [gettHex, setGettHex] = useState('#3b0764');
  const [oppHex, setOppHex] = useState('#64748b');
  const [oppCode, setOppCode] = useState('OPP');
  const [gettLogo, setGettLogo] = useState('');
  const [oppLogo, setOppLogo] = useState('');
  const [showHtmlModal, setShowHtmlModal] = useState(false);
  const [htmlTab, setHtmlTab] = useState('preview');

  const activeComp = useMemo(
    () => seasonComps.find((c) => c.id === selectedCompId) || seasonComps[0] || null,
    [seasonComps, selectedCompId]
  );

  const eventBouts = useMemo(() => {
    if (!activeComp) return [];
    return allBouts.filter((b) => b.competitionId === activeComp.id);
  }, [allBouts, activeComp]);

  useEffect(() => {
    setExpandedBoutIds({});
    const detectedCode = eventBouts.find((b) => b.opponentSchool)?.opponentSchool;
    setOppCode(detectedCode ? String(detectedCode).toUpperCase() : 'OPP');
  }, [activeComp?.id]);

  function handleLogoPngUpload(e, setter) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setter(String(ev.target?.result || ''));
    };
    reader.readAsDataURL(file);
  }

  const sidearmHtml = useMemo(() => {
    if (!activeComp || !eventBouts.length) return '';
    if (activeComp.eventType === 'dual') {
      return buildEnhancedDualSidearmHtml(activeComp, eventBouts, {
        gettHex,
        oppHex,
        oppCode,
        gettLogo,
        oppLogo
      });
    }
    return buildEnhancedTournamentSidearmHtml(activeComp, eventBouts);
  }, [activeComp, eventBouts, gettHex, oppHex, oppCode, gettLogo, oppLogo]);

  const dualData = useMemo(() => {
    if (!activeComp || activeComp.eventType !== 'dual') return null;
    const ordered = eventBouts
      .slice()
      .sort((a, b) => (a.boutOrder || 0) - (b.boutOrder || 0));
    let runUs = 0;
    let runOpp = 0;
    const varsity = ordered
      .filter((b) => !b.isExhibition)
      .map((b) => {
        runUs += Number(b.teamPtsFor || 0);
        runOpp += Number(b.teamPtsAgainst || 0);
        return { ...b, runUs, runOpp };
      });
    const exhibition = ordered.filter((b) => b.isExhibition);
    const dedUs = Number(activeComp.teamDeductionUs || 0);
    const dedOpp = Number(activeComp.teamDeductionOpp || 0);
    const tbWinner = activeComp.tiebreakerWinner || '';
    const usTotal =
      activeComp.teamScoreUs ?? Math.max(0, runUs - dedUs) + (tbWinner === 'us' ? 1 : 0);
    const oppTotal =
      activeComp.teamScoreOpp ?? Math.max(0, runOpp - dedOpp) + (tbWinner === 'opp' ? 1 : 0);
    return { varsity, exhibition, usTotal, oppTotal, dedUs, dedOpp, tbWinner };
  }, [activeComp, eventBouts]);

  const tournamentGrouped = useMemo(() => {
    if (!activeComp || activeComp.eventType === 'dual') return [];
    const weightMap = new Map();
    for (const b of eventBouts) {
      const wt = String(b.weight || '');
      if (!weightMap.has(wt)) weightMap.set(wt, []);
      weightMap.get(wt).push(b);
    }
    return Array.from(weightMap.keys())
      .sort((a, b) => Number(a) - Number(b))
      .map((wt) => {
        const wtBouts = weightMap.get(wt);
        const athMap = new Map();
        for (const b of wtBouts) {
          const key = b.athleteId || b.wrestlerName;
          if (!athMap.has(key)) {
            athMap.set(key, {
              athleteId: key,
              wrestlerName: b.wrestlerName,
              bouts: [],
              wins: 0,
              losses: 0,
              placeFinish: ''
            });
          }
          const entry = athMap.get(key);
          entry.bouts.push(b);
          if (b.result === 'W') entry.wins++;
          if (b.result === 'L') entry.losses++;
          const pl = inferPlacementFromRound(b.round, b.result);
          if (pl) entry.placeFinish = pl;
        }
        const athletes = Array.from(athMap.values())
          .map((ath) => {
            ath.bouts.sort((a, b) => (a.roundOrder || 0) - (b.roundOrder || 0));
            return ath;
          })
          .sort((a, b) => a.wrestlerName.localeCompare(b.wrestlerName));
        return { weight: wt, athletes };
      });
  }, [activeComp, eventBouts]);

  async function handleCopyHtml() {
    if (!sidearmHtml) return;
    try {
      await navigator.clipboard.writeText(sidearmHtml);
      onNotify?.('Copied Sidearm Sports HTML box score to clipboard.');
    } catch {
      setShowHtmlModal(true);
    }
  }

  return (
    <div className="space-y-5">
      {/* TOP BAR: SEASON + EVENT SELECTOR + EXPORT ACTIONS */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label
              htmlFor="boxscore-season-select"
              className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5"
            >
              Season
            </label>
            <select
              id="boxscore-season-select"
              name="boxscoreSeasonSelect"
              value={selectedSeason}
              onChange={(e) => {
                setSelectedSeason(e.target.value);
                setSelectedCompId('');
              }}
              className="bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 text-xs sm:text-sm font-bold text-purple-950"
            >
              {seasons.map((s) => (
                <option key={s.seasonId} value={s.seasonId}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="boxscore-comp-select"
              className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5"
            >
              Event ({seasonComps.length})
            </label>
            <select
              id="boxscore-comp-select"
              name="boxscoreCompSelect"
              value={activeComp?.id || ''}
              onChange={(e) => setSelectedCompId(e.target.value)}
              className="bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 text-xs sm:text-sm font-bold text-slate-900 min-w-[230px]"
            >
              {seasonComps.length === 0 ? (
                <option value="">No events on {selectedSeason} schedule</option>
              ) : (
                seasonComps.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.date ? `${c.date} — ` : ''}
                    {c.name} ({c.eventType === 'dual' ? 'Dual' : 'Tournament'})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {activeComp && eventBouts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeComp.eventType === 'dual' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const anyOpen = Object.values(expandedBoutIds).some(Boolean);
                    if (anyOpen) {
                      setExpandedBoutIds({});
                    } else {
                      const next = {};
                      eventBouts.forEach((b) => {
                        next[b.id] = true;
                      });
                      setExpandedBoutIds(next);
                    }
                  }}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold px-3 py-2 rounded-md cursor-pointer"
                >
                  {Object.values(expandedBoutIds).some(Boolean)
                    ? 'Collapse All Scoresheets'
                    : 'Expand All Scoresheets'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBrandConfig((v) => !v)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold px-3 py-2 rounded-md cursor-pointer"
                >
                  Team Colors &amp; Logos
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleCopyHtml}
              className="bg-purple-900 hover:bg-purple-800 text-white text-xs font-bold px-3.5 py-2 rounded-md cursor-pointer"
            >
              Copy Sidearm HTML
            </button>
            <button
              type="button"
              onClick={() => setShowHtmlModal(true)}
              className="bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold px-3.5 py-2 rounded-md cursor-pointer"
            >
              View / Download HTML
            </button>
          </div>
        )}
      </div>

      {/* OPTIONAL DUAL TEAM HEX & LOGO PANEL */}
      {activeComp?.eventType === 'dual' && showBrandConfig && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
          <div>
            <label htmlFor="brand-opp-code" className="block font-bold text-slate-700 mb-1">
              Opponent Short Code
            </label>
            <input
              id="brand-opp-code"
              name="brandOppCode"
              type="text"
              maxLength={6}
              value={oppCode}
              onChange={(e) => setOppCode(e.target.value.toUpperCase())}
              placeholder="e.g., SHIP"
              className="w-full rounded border border-slate-300 px-2.5 py-1 font-mono font-bold uppercase"
            />
          </div>
          <div>
            <label htmlFor="brand-gett-hex-picker" className="block font-bold text-slate-700 mb-1">
              Gettysburg Badge Hex
            </label>
            <div className="flex items-center gap-2">
              <input
                id="brand-gett-hex-picker"
                name="brandGettHexPicker"
                type="color"
                value={gettHex}
                onChange={(e) => setGettHex(e.target.value)}
                className="h-7 w-10 border border-slate-300 rounded cursor-pointer"
              />
              <label htmlFor="brand-gett-hex-text" className="sr-only">
                Gettysburg Badge Hex Value
              </label>
              <input
                id="brand-gett-hex-text"
                name="brandGettHexText"
                type="text"
                value={gettHex}
                onChange={(e) => setGettHex(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono"
              />
            </div>
          </div>
          <div>
            <label htmlFor="brand-opp-hex-picker" className="block font-bold text-slate-700 mb-1">
              Opponent Badge Hex
            </label>
            <div className="flex items-center gap-2">
              <input
                id="brand-opp-hex-picker"
                name="brandOppHexPicker"
                type="color"
                value={oppHex}
                onChange={(e) => setOppHex(e.target.value)}
                className="h-7 w-10 border border-slate-300 rounded cursor-pointer"
              />
              <label htmlFor="brand-opp-hex-text" className="sr-only">
                Opponent Badge Hex Value
              </label>
              <input
                id="brand-opp-hex-text"
                name="brandOppHexText"
                type="text"
                value={oppHex}
                onChange={(e) => setOppHex(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono"
              />
            </div>
          </div>
          <div>
            <label htmlFor="brand-gett-logo" className="block font-bold text-slate-700 mb-1">
              Gettysburg Logo (.PNG)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="brand-gett-logo"
                name="brandGettLogo"
                type="file"
                accept="image/png"
                onChange={(e) => handleLogoPngUpload(e, setGettLogo)}
                className="w-full text-[11px] text-slate-600 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[11px] file:font-bold file:bg-slate-800 file:text-white cursor-pointer"
              />
              {gettLogo && (
                <button
                  type="button"
                  onClick={() => setGettLogo('')}
                  className="text-rose-700 font-bold text-[11px] px-1 cursor-pointer"
                  title="Remove logo"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
          <div>
            <label htmlFor="brand-opp-logo" className="block font-bold text-slate-700 mb-1">
              Opponent Logo (.PNG)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="brand-opp-logo"
                name="brandOppLogo"
                type="file"
                accept="image/png"
                onChange={(e) => handleLogoPngUpload(e, setOppLogo)}
                className="w-full text-[11px] text-slate-600 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[11px] file:font-bold file:bg-slate-800 file:text-white cursor-pointer"
              />
              {oppLogo && (
                <button
                  type="button"
                  onClick={() => setOppLogo('')}
                  className="text-rose-700 font-bold text-[11px] px-1 cursor-pointer"
                  title="Remove logo"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BOX SCORE RENDERER */}
      {!activeComp || eventBouts.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 shadow-sm text-center text-xs text-slate-500">
          No bouts ingested for {activeComp?.name || 'this event'} yet. Import a dual score sheet
          or tournament CSV in Pillar 2 first.
        </div>
      ) : activeComp.eventType === 'dual' && dualData ? (
        (() => {
          const gettIsHome = activeComp.locationType !== 'away';
          const cleanOppName = activeComp.name.replace(/^(vs\.?|at|@)\s+/i, '').trim();
          const cleanOppCode = (oppCode || 'OPP').trim().toUpperCase() || 'OPP';
          const leftSide = gettIsHome
            ? {
                name: cleanOppName,
                code: cleanOppCode,
                score: dualData.oppTotal,
                logo: oppLogo,
                scoreClass: 'text-slate-700'
              }
            : {
                name: 'Gettysburg',
                code: 'GC',
                score: dualData.usTotal,
                logo: gettLogo,
                scoreClass: 'text-purple-950'
              };
          const rightSide = gettIsHome
            ? {
                name: 'Gettysburg',
                code: 'GC',
                score: dualData.usTotal,
                logo: gettLogo,
                scoreClass: 'text-purple-950'
              }
            : {
                name: cleanOppName,
                code: cleanOppCode,
                score: dualData.oppTotal,
                logo: oppLogo,
                scoreClass: 'text-slate-700'
              };
          const formattedDate = formatDisplayDateMDY(activeComp.date);
          const metaLine = [formattedDate, activeComp.venue].filter(Boolean).join(' • ');

          const gcVarsityWins = dualData.varsity.filter((b) => b.result === 'W').length;
          const gcVarsityLosses = dualData.varsity.filter((b) => b.result === 'L').length;
          const gcBonusWins = dualData.varsity.filter(
            (b) =>
              b.result === 'W' &&
              ['FALL', 'TF'].includes(String(b.method || '').toUpperCase())
          ).length;
          const gcPts1Total = dualData.varsity.reduce((acc, b) => acc + Number(b.pts1 || 0), 0);
          const gcPts2Total = dualData.varsity.reduce((acc, b) => acc + Number(b.pts2 || 0), 0);
          const gcPts4Total = dualData.varsity.reduce((acc, b) => acc + Number(b.pts4 || 0), 0);
          const gcPts5Total = dualData.varsity.reduce((acc, b) => acc + Number(b.pts5 || 0), 0);

          const renderLivePeriodTable = (b) => {
            const periods =
              Array.isArray(b.periodLog) && b.periodLog.length >= 2
                ? b.periodLog
                : [
                    { period: 1, us: [], opp: [] },
                    { period: 2, us: [], opp: [] }
                  ];
            const method = String(b.method || '').toUpperCase();
            const timeStr = formatDuration(b.durationSec);
            const hasStoppage = ['FALL', 'TF', 'INJ', 'DEF'].includes(method) || Boolean(timeStr);
            const stopLabel =
              method === 'FALL'
                ? timeStr
                  ? `FALL ${timeStr}`
                  : 'FALL'
                : timeStr || method;
            const endPeriod =
              periods[1] && periods[1].us.length === 0 && periods[1].opp.length === 0 ? 1 : 2;

            const usFinal =
              b.winnerScore != null && b.loserScore != null
                ? b.result === 'W'
                  ? b.winnerScore
                  : b.loserScore
                : '—';
            const oppFinal =
              b.winnerScore != null && b.loserScore != null
                ? b.result === 'W'
                  ? b.loserScore
                  : b.winnerScore
                : '—';

            const renderTokens = (tokens, pNum, isWinnerSide) => {
              const norm = (tokens || []).map((t) => {
                const m = t.match(/^(?:Td|N|R|E|P|C|SW|\+)?([1245])$/i);
                return m ? `+${m[1]}` : t;
              });
              const showBadge = hasStoppage && endPeriod === pNum && isWinnerSide;
              return (
                <>
                  {norm.length ? norm.join(' ') : !showBadge ? '—' : ''}
                  {showBadge && (
                    <span className="ml-1.5 inline-block bg-slate-200 text-slate-800 border border-slate-400 rounded px-1.5 py-0 text-[10px] font-extrabold">
                      {stopLabel}
                    </span>
                  )}
                </>
              );
            };

            return (
              <table className="w-full text-xs border border-slate-300 bg-white">
                <thead>
                  <tr className="bg-slate-700 text-white text-[10px] uppercase">
                    <th className="py-1.5 px-2.5 text-left">Wrestler</th>
                    <th className="py-1.5 px-2.5 text-left">Period 1</th>
                    <th className="py-1.5 px-2.5 text-left">Period 2</th>
                    <th className="py-1.5 px-2.5 text-center w-16">Final</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-1.5 px-2.5 font-bold text-slate-900 whitespace-nowrap">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-sm mr-2 align-middle"
                        style={{ backgroundColor: gettHex }}
                      />
                      {b.wrestlerName}
                    </td>
                    <td className="py-1.5 px-2.5 font-mono">
                      {renderTokens(periods[0].us, 1, b.result === 'W')}
                    </td>
                    <td className="py-1.5 px-2.5 font-mono">
                      {renderTokens(periods[1].us, 2, b.result === 'W')}
                    </td>
                    <td className="py-1.5 px-2.5 text-center font-mono font-extrabold text-purple-950">
                      {usFinal}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-2.5 font-bold text-slate-900 whitespace-nowrap">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-sm mr-2 align-middle"
                        style={{ backgroundColor: oppHex }}
                      />
                      {b.opponentName}
                    </td>
                    <td className="py-1.5 px-2.5 font-mono">
                      {renderTokens(periods[0].opp, 1, b.result === 'L')}
                    </td>
                    <td className="py-1.5 px-2.5 font-mono">
                      {renderTokens(periods[1].opp, 2, b.result === 'L')}
                    </td>
                    <td className="py-1.5 px-2.5 text-center font-mono font-extrabold text-slate-700">
                      {oppFinal}
                    </td>
                  </tr>
                </tbody>
              </table>
            );
          };

          return (
            <div className="space-y-4">
              {metaLine && (
                <div className="bg-slate-200/80 border border-slate-300 border-l-4 border-l-purple-950 rounded-lg px-4 py-2.5 text-sm sm:text-base font-extrabold text-slate-900">
                  {metaLine}
                </div>
              )}

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                <div className="md:col-span-4 p-4 flex flex-col items-center justify-center text-center">
                  {leftSide.logo && (
                    <img
                      src={leftSide.logo}
                      alt={leftSide.name}
                      className="h-12 w-12 object-contain mb-1.5"
                    />
                  )}
                  <div className="font-extrabold text-sm sm:text-base text-slate-900">
                    {leftSide.name}{' '}
                    <span className="text-xs font-bold text-slate-500">({leftSide.code})</span>
                  </div>
                  <div className={`text-3xl font-black mt-1 ${leftSide.scoreClass}`}>
                    {leftSide.score}
                  </div>
                </div>

                <div className="md:col-span-4 p-4 flex flex-col items-center justify-center text-center">
                  {rightSide.logo && (
                    <img
                      src={rightSide.logo}
                      alt={rightSide.name}
                      className="h-12 w-12 object-contain mb-1.5"
                    />
                  )}
                  <div className="font-extrabold text-sm sm:text-base text-slate-900">
                    {rightSide.name}{' '}
                    <span className="text-xs font-bold text-slate-500">({rightSide.code})</span>
                  </div>
                  <div className={`text-3xl font-black mt-1 ${rightSide.scoreClass}`}>
                    {rightSide.score}
                  </div>
                </div>

                <div className="md:col-span-4 p-4 bg-slate-50 flex flex-col justify-center space-y-1.5 text-xs">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-purple-950 border-b border-slate-200 pb-1">
                    Dual Match Summary
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 font-semibold">Varsity Bouts:</span>
                    <span className="font-extrabold text-slate-900">
                      GC {gcVarsityWins}-{gcVarsityLosses}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 font-semibold">GC Bonus Wins:</span>
                    <span className="font-extrabold text-slate-900">{gcBonusWins}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 font-semibold">GC Scoring Moves:</span>
                    <span className="font-bold text-slate-800">
                      {gcPts1Total} (+1) &bull; {gcPts2Total} (+2) &bull; {gcPts4Total} (+4) &bull;{' '}
                      {gcPts5Total} (+5)
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-800 text-white uppercase text-[11px]">
                      <th className="py-2.5 px-2 w-7"></th>
                      <th className="py-2.5 px-3 text-left w-16">Wt.</th>
                      <th className="py-2.5 px-3 text-left">Result</th>
                      <th className="py-2.5 px-3 text-left w-36">Decision</th>
                      <th className="py-2.5 px-3 text-center w-14">{leftSide.code}</th>
                      <th className="py-2.5 px-3 text-center w-14">{rightSide.code}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {dualData.varsity.map((b) => {
                      const isForfeit = String(b.method || '').toUpperCase() === 'FOR';
                      const isOpen = !isForfeit && Boolean(expandedBoutIds[b.id]);
                      const leftRun = gettIsHome ? b.runOpp : b.runUs;
                      const rightRun = gettIsHome ? b.runUs : b.runOpp;
                      return (
                        <React.Fragment key={b.id}>
                          <tr
                            onClick={() => {
                              if (!isForfeit) {
                                setExpandedBoutIds((prev) => ({ ...prev, [b.id]: !prev[b.id] }));
                              }
                            }}
                            className={
                              isForfeit ? 'bg-white' : 'hover:bg-slate-50 cursor-pointer'
                            }
                          >
                            <td className="py-2.5 px-2 text-center font-bold text-purple-950">
                              {isForfeit ? '' : isOpen ? '▼' : '▶'}
                            </td>
                            <td className="py-2.5 px-3 font-extrabold text-purple-950">
                              {b.weight}
                            </td>
                            <td className="py-2.5 px-3 text-slate-900">
                              {b.result === 'W' ? (
                                <>
                                  <strong>{b.wrestlerName}</strong> (GC) over {b.opponentName} (
                                  {cleanOppCode})
                                </>
                              ) : (
                                <>
                                  <strong>{b.opponentName}</strong> ({cleanOppCode}) over{' '}
                                  {b.wrestlerName} (GC)
                                </>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-purple-950">
                              {b.scoreDetail}
                            </td>
                            <td className="py-2.5 px-3 text-center font-extrabold">{leftRun}</td>
                            <td className="py-2.5 px-3 text-center font-extrabold">{rightRun}</td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-slate-50">
                              <td colSpan={6} className="px-4 py-3">
                                {renderLivePeriodTable(b)}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                {(dualData.dedUs > 0 || dualData.dedOpp > 0) && (
                  <div className="bg-rose-50 border-t border-rose-200 px-4 py-2 text-xs font-bold text-rose-900">
                    *{' '}
                    {[
                      dualData.dedUs > 0
                        ? `Gettysburg deducted ${dualData.dedUs} team point${
                            dualData.dedUs === 1 ? '' : 's'
                          }`
                        : '',
                      dualData.dedOpp > 0
                        ? `${cleanOppName} deducted ${dualData.dedOpp} team point${
                            dualData.dedOpp === 1 ? '' : 's'
                          }`
                        : ''
                    ]
                      .filter(Boolean)
                      .join('; ')}
                    {activeComp.teamDeductionNote ? ` (${activeComp.teamDeductionNote})` : ''}
                  </div>
                )}
                {dualData.tbWinner && (
                  <div className="bg-purple-50 border-t border-purple-200 px-4 py-2 text-xs font-bold text-purple-950">
                    *{' '}
                    {dualData.tbWinner === 'us'
                      ? `Gettysburg ${dualData.usTotal}, ${cleanOppName} ${dualData.oppTotal}`
                      : `${cleanOppName} ${dualData.oppTotal}, Gettysburg ${dualData.usTotal}`}
                    , {activeComp.tiebreakerCriterion || 'criterion 3.21'} (+1 team point awarded)
                  </div>
                )}
              </div>

              {dualData.exhibition.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                  <div className="bg-slate-800 text-white px-4 py-2 text-xs font-extrabold uppercase tracking-wider">
                    Extra / Exhibition Matches
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <tbody className="divide-y divide-slate-200">
                      {dualData.exhibition.map((b) => {
                        const isForfeit = String(b.method || '').toUpperCase() === 'FOR';
                        const isOpen = !isForfeit && Boolean(expandedBoutIds[b.id]);
                        return (
                          <React.Fragment key={b.id}>
                            <tr
                              onClick={() => {
                                if (!isForfeit) {
                                  setExpandedBoutIds((prev) => ({
                                    ...prev,
                                    [b.id]: !prev[b.id]
                                  }));
                                }
                              }}
                              className={
                                isForfeit ? 'bg-white' : 'hover:bg-amber-50/40 cursor-pointer'
                              }
                            >
                              <td className="py-2.5 px-2 text-center font-bold text-amber-900 w-7">
                                {isForfeit ? '' : isOpen ? '▼' : '▶'}
                              </td>
                              <td className="py-2.5 px-3 font-extrabold text-amber-900 w-16">
                                *{b.weight}
                              </td>
                              <td className="py-2.5 px-3 text-slate-900">
                                {b.result === 'W' ? (
                                  <>
                                    <strong>{b.wrestlerName}</strong> (GC) over {b.opponentName} (
                                    {cleanOppCode})
                                  </>
                                ) : (
                                  <>
                                    <strong>{b.opponentName}</strong> ({cleanOppCode}) over{' '}
                                    {b.wrestlerName} (GC)
                                  </>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-bold text-purple-950 w-36">
                                {b.scoreDetail}
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="bg-slate-50">
                                <td colSpan={4} className="px-4 py-3">
                                  {renderLivePeriodTable(b)}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        <div className="space-y-4">
          {tournamentGrouped.map((wg) => (
            <div
              key={wg.weight}
              className="bg-white rounded-xl border border-slate-300 overflow-hidden shadow-sm"
            >
              <div className="bg-purple-950 text-white px-4 py-2.5 text-sm font-extrabold tracking-wide">
                {wg.weight} lbs
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-800 text-white text-[11px] uppercase">
                    <th className="py-1.5 px-3 text-left w-40">Round</th>
                    <th className="py-1.5 px-3 text-left">Opponent</th>
                    <th className="py-1.5 px-3 text-center w-14">W/L</th>
                    <th className="py-1.5 px-3 text-left w-36">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {wg.athletes.map((ath) => (
                    <React.Fragment key={ath.athleteId}>
                      <tr className="bg-slate-200 border-t-2 border-slate-400 border-b border-slate-300">
                        <td colSpan={4} className="py-2 px-3 font-extrabold text-slate-900">
                          {ath.wrestlerName}{' '}
                          <span className="font-bold text-slate-700">
                            ({ath.wins}-{ath.losses})
                          </span>
                          {ath.placeFinish && (
                            <span
                              className={`ml-2 text-[11px] font-extrabold px-2 py-0.5 rounded ${getPlaceBadgeClass(
                                ath.placeFinish
                              )}`}
                            >
                              {ath.placeFinish} Place
                            </span>
                          )}
                        </td>
                      </tr>
                      {ath.bouts.map((b, i) => (
                        <tr
                          key={b.id || i}
                          className={
                            i % 2 === 0
                              ? 'bg-white border-b border-slate-200'
                              : 'bg-slate-50 border-b border-slate-200'
                          }
                        >
                          <td className="py-1.5 px-3 text-slate-700">{b.round || '—'}</td>
                          <td className="py-1.5 px-3 text-slate-900">
                            <strong>{b.opponentName}</strong>
                            {b.opponentSchool && (
                              <span className="text-slate-500"> ({b.opponentSchool})</span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-center font-extrabold">
                            <span
                              className={
                                b.result === 'W'
                                  ? 'text-emerald-700'
                                  : b.result === 'L'
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                              }
                            >
                              {b.result}
                            </span>
                          </td>
                          <td className="py-1.5 px-3 font-mono font-bold text-purple-950">
                            {b.scoreDetail}
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* SIDEARM HTML PREVIEW & EXPORT MODAL */}
      {showHtmlModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-4xl w-full p-5 shadow-2xl space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold text-purple-950">
                  Sidearm Sports Box Score HTML
                </h3>
                <button
                  type="button"
                  onClick={() => setHtmlTab('preview')}
                  className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${
                    htmlTab === 'preview'
                      ? 'bg-purple-950 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Live Preview
                </button>
                <button
                  type="button"
                  onClick={() => setHtmlTab('code')}
                  className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${
                    htmlTab === 'code'
                      ? 'bg-purple-950 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Raw HTML
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowHtmlModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>

            <div className="overflow-y-auto flex-1 border border-slate-200 rounded-lg p-4 bg-slate-50">
              {htmlTab === 'preview' ? (
                <div dangerouslySetInnerHTML={{ __html: sidearmHtml }} />
              ) : (
                <>
                  <label htmlFor="boxscore-html-raw" className="sr-only">
                    Raw Sidearm HTML
                  </label>
                  <textarea
                    id="boxscore-html-raw"
                    name="boxscoreHtmlRaw"
                    readOnly
                    rows={16}
                    value={sidearmHtml}
                    className="w-full font-mono text-xs bg-white border border-slate-300 rounded p-3"
                  />
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${slugifyId('box', activeComp?.name || 'event')}.html`,
                    sidearmHtml,
                    'text/html;charset=utf-8;'
                  )
                }
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
              >
                Download .HTML
              </button>
              <button
                type="button"
                onClick={handleCopyHtml}
                className="px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 text-white cursor-pointer"
              >
                Copy HTML to Clipboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 7B. PILLAR 4: SEASON & CAREER COMPILER
// ============================================================================
function buildSeasonStatsSidearmHtml(scopeLabel, rows, teamSummary) {
  const bodyRows = rows
    .map((r, idx) => {
      const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      return `<tr style="background:${bg};border-bottom:1px solid #e2e8f0;">
      <td style="padding:6px 8px;font-weight:700;color:#0f172a;white-space:nowrap;">${escapeHtml(
        r.name
      )}</td>
      <td style="padding:6px 8px;text-align:center;color:#334155;">${escapeHtml(
        r.weightsLabel
      )}</td>
      <td style="padding:6px 8px;text-align:center;font-weight:800;color:#3b0764;">${r.wins}-${
        r.losses
      }</td>
      <td style="padding:6px 8px;text-align:center;color:#334155;">${r.dualWins}-${
        r.dualLosses
      }</td>
      <td style="padding:6px 8px;text-align:center;color:#334155;">${r.tourneyWins}-${
        r.tourneyLosses
      }</td>
      <td style="padding:6px 8px;text-align:center;font-weight:700;">${r.falls}</td>
      <td style="padding:6px 8px;text-align:center;">${r.tf}</td>
      <td style="padding:6px 8px;text-align:center;">${r.dec}</td>
      <td style="padding:6px 8px;text-align:center;font-weight:700;color:#047857;">${
        r.bonusPct
      }%</td>
      <td style="padding:6px 8px;text-align:center;">${r.pts1}</td>
      <td style="padding:6px 8px;text-align:center;">${r.pts2}</td>
      <td style="padding:6px 8px;text-align:center;">${r.pts4}</td>
      <td style="padding:6px 8px;text-align:center;">${r.pts5}</td>
      <td style="padding:6px 8px;text-align:center;font-family:monospace;">${escapeHtml(
        r.fastestPinLabel || '—'
      )}</td>
    </tr>`;
    })
    .join('\n');

  return `<div style="font-family:Arial,sans-serif;max-width:1040px;">
  <div style="background:#3b0764;color:#ffffff;padding:10px 14px;font-size:15px;font-weight:800;">Gettysburg Women&apos;s Wrestling — ${escapeHtml(
    scopeLabel
  )} Statistics</div>
  <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-top:none;padding:8px 14px;font-size:12px;color:#1e293b;margin-bottom:10px;">
    <strong>Individual Bouts:</strong> ${teamSummary.wins}-${teamSummary.losses} (${
    teamSummary.winPct
  }%) &bull; <strong>Bonus Wins:</strong> ${teamSummary.bonusWins} (${
    teamSummary.bonusPct
  }%) &bull; <strong>Falls:</strong> ${teamSummary.falls} &bull; <strong>TF:</strong> ${
    teamSummary.tf
  } &bull; <strong>DEC:</strong> ${teamSummary.dec} &bull; <strong>Scoring Moves:</strong> ${
    teamSummary.pts1
  } (+1), ${teamSummary.pts2} (+2), ${teamSummary.pts4} (+4), ${teamSummary.pts5} (+5)
  </div>
  <table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #cbd5e1;">
    <thead>
      <tr style="background:#1e293b;color:#f8fafc;font-size:11px;text-transform:uppercase;">
        <th style="padding:7px 8px;text-align:left;">Wrestler</th>
        <th style="padding:7px 8px;text-align:center;">Wt</th>
        <th style="padding:7px 8px;text-align:center;">Overall</th>
        <th style="padding:7px 8px;text-align:center;">Dual</th>
        <th style="padding:7px 8px;text-align:center;">Tourney</th>
        <th style="padding:7px 8px;text-align:center;">FALL</th>
        <th style="padding:7px 8px;text-align:center;">TF</th>
        <th style="padding:7px 8px;text-align:center;">DEC</th>
        <th style="padding:7px 8px;text-align:center;">Bonus%</th>
        <th style="padding:7px 8px;text-align:center;">+1</th>
        <th style="padding:7px 8px;text-align:center;">+2</th>
        <th style="padding:7px 8px;text-align:center;">+4</th>
        <th style="padding:7px 8px;text-align:center;">+5</th>
        <th style="padding:7px 8px;text-align:center;">Fast Pin</th>
      </tr>
    </thead>
    <tbody>
${bodyRows}
    </tbody>
  </table>
</div>`;
}

function SeasonCareerCompilerSection({
  seasons,
  selectedSeason,
  setSelectedSeason,
  allRoster,
  allCompetitions,
  allBouts,
  onNotify
}) {
  const [scopeMode, setScopeMode] = useState('season');
  const [activeTab, setActiveTab] = useState('individuals');
  const [weightFilter, setWeightFilter] = useState('ALL');
  const [eventTypeFilter, setEventTypeFilter] = useState('ALL');
  const [includeExhibitions, setIncludeExhibitions] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('wins');
  const [sortDir, setSortDir] = useState('desc');
  const [expandedAthleteIds, setExpandedAthleteIds] = useState({});
  const [showHtmlModal, setShowHtmlModal] = useState(false);
  const [showMeetNotesModal, setShowMeetNotesModal] = useState(false);
  const [activeMeetNotesReport, setActiveMeetNotesReport] = useState('all');

  const compLookup = useMemo(() => {
    const map = new Map();
    for (const c of allCompetitions) {
      map.set(c.id, c);
    }
    return map;
  }, [allCompetitions]);

  const scopedBouts = useMemo(() => {
    return allBouts.filter((b) => {
      if (String(b.method || '').toUpperCase() === 'BYE' || b.result === 'BYE') return false;
      if (scopeMode === 'season' && b.seasonId !== selectedSeason) return false;
      if (weightFilter !== 'ALL' && String(b.weight) !== String(weightFilter)) return false;
      if (eventTypeFilter === 'dual' && b.eventType !== 'dual') return false;
      if (eventTypeFilter === 'tournament' && b.eventType !== 'tournament') return false;
      if (eventTypeFilter === 'conference') {
        const comp = compLookup.get(b.competitionId);
        if (!comp?.isConference) return false;
      }
      if (eventTypeFilter === 'postseason') {
        const comp = compLookup.get(b.competitionId);
        if (!comp?.isPostseason) return false;
      }
      if (!includeExhibitions && b.isExhibition) return false;
      return true;
    });
  }, [allBouts, compLookup, scopeMode, selectedSeason, weightFilter, eventTypeFilter, includeExhibitions]);

  const rosterLookup = useMemo(() => {
    const map = new Map();
    for (const r of allRoster) {
      map.set(r.id, r);
    }
    return map;
  }, [allRoster]);

  const compiledWrestlers = useMemo(() => {
    const byAth = new Map();

    for (const b of scopedBouts) {
      const rawNameClean = String(b.wrestlerName || '').trim().toLowerCase();
      if (
        rawNameClean === 'forfeit' ||
        rawNameClean === 'unknown' ||
        b.athleteId === 'wrestler_forfeit'
      ) {
        continue;
      }

      const key = b.athleteId || slugifyId('wrestler', b.wrestlerName);
      if (!byAth.has(key)) {
        const profile = rosterLookup.get(key);
        byAth.set(key, {
          athleteId: key,
          name: profile?.name || b.wrestlerName || 'Unknown',
          classYear:
            scopeMode === 'season'
              ? profile?.seasonMeta?.[selectedSeason]?.classYear || profile?.classYear || ''
              : profile?.classYear || '',
          seasonsSet: new Set(profile?.seasons || (b.seasonId ? [b.seasonId] : [])),
          weightsSet: new Set(),
          bouts: [],
          wins: 0,
          losses: 0,
          dualWins: 0,
          dualLosses: 0,
          tourneyWins: 0,
          tourneyLosses: 0,
          falls: 0,
          tf: 0,
          dec: 0,
          otherWins: 0,
          pinDurations: [],
          winDurations: [],
          pts1: 0,
          pts2: 0,
          pts4: 0,
          pts5: 0
        });
      }

      const rec = byAth.get(key);
      if (b.seasonId) rec.seasonsSet.add(b.seasonId);
      if (b.weight) rec.weightsSet.add(String(b.weight));
      rec.bouts.push(b);

      const isWin = b.result === 'W';
      const isLoss = b.result === 'L';
      const method = String(b.method || '').toUpperCase();
      const dur = b.durationSec != null && Number(b.durationSec) > 0 ? Number(b.durationSec) : null;

      if (isWin) {
        rec.wins++;
        if (b.eventType === 'dual') rec.dualWins++;
        else rec.tourneyWins++;

        if (method === 'FALL' || method === 'F' || method === 'PIN' || method === 'VFA') {
          rec.falls++;
          if (dur != null) {
            rec.pinDurations.push(dur);
            rec.winDurations.push(dur);
          }
        } else if (method === 'TF' || method === 'VSU' || method === 'VSU1') {
          rec.tf++;
          if (dur != null) rec.winDurations.push(dur);
        } else if (method === 'DEC' || method === 'VPO' || method === 'VPO1') {
          rec.dec++;
        } else {
          rec.otherWins++;
        }
      } else if (isLoss) {
        rec.losses++;
        if (b.eventType === 'dual') rec.dualLosses++;
        else rec.tourneyLosses++;
      }

      rec.pts1 += Number(b.pts1 || 0);
      rec.pts2 += Number(b.pts2 || 0);
      rec.pts4 += Number(b.pts4 || 0);
      rec.pts5 += Number(b.pts5 || 0);
    }

    const q = searchQuery.trim().toLowerCase();

    const rows = Array.from(byAth.values())
      .map((rec) => {
        const total = rec.wins + rec.losses;
        const winPct = total > 0 ? ((rec.wins / total) * 100).toFixed(1) : '0.0';
        const bonusWins = rec.falls + rec.tf;
        const bonusPct = rec.wins > 0 ? ((bonusWins / rec.wins) * 100).toFixed(1) : '0.0';
        const fastestPinSec =
          rec.pinDurations.length > 0 ? Math.min(...rec.pinDurations) : null;
        const avgPinSec =
          rec.pinDurations.length > 0
            ? rec.pinDurations.reduce((a, c) => a + c, 0) / rec.pinDurations.length
            : null;
        const avgWinSec =
          rec.winDurations.length > 0
            ? rec.winDurations.reduce((a, c) => a + c, 0) / rec.winDurations.length
            : null;
        const weightsSorted = Array.from(rec.weightsSet).sort((a, b) => Number(a) - Number(b));

        rec.bouts.sort(compareBoutsChronological);

        return {
          ...rec,
          total,
          winPct: Number(winPct),
          bonusWins,
          bonusPct: Number(bonusPct),
          fastestPinSec,
          fastestPinLabel: fastestPinSec != null ? formatDuration(fastestPinSec) : '',
          avgPinSec,
          avgPinLabel: avgPinSec != null ? formatDuration(avgPinSec) : '',
          avgWinSec,
          avgWinLabel: avgWinSec != null ? formatDuration(avgWinSec) : '',
          weightsLabel: weightsSorted.join('/') || '—',
          seasonsCount: rec.seasonsSet.size
        };
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          r.weightsLabel.includes(q) ||
          r.classYear.toLowerCase().includes(q)
        );
      });

    rows.sort((a, b) => {
      const mult = sortDir === 'asc' ? 1 : -1;
      if (sortBy === 'name') return mult * a.name.localeCompare(b.name);
      if (sortBy === 'fastestPin') {
        const av = a.fastestPinSec ?? 999999;
        const bv = b.fastestPinSec ?? 999999;
        return mult * (av - bv);
      }
      if (sortBy === 'avgPin') {
        const av = a.avgPinSec ?? 999999;
        const bv = b.avgPinSec ?? 999999;
        return mult * (av - bv);
      }
      const diff = (Number(a[sortBy]) || 0) - (Number(b[sortBy]) || 0);
      if (diff !== 0) return mult * diff;
      return b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name);
    });

    return rows;
  }, [scopedBouts, rosterLookup, scopeMode, selectedSeason, searchQuery, sortBy, sortDir]);

  const teamSummary = useMemo(() => {
    let wins = 0;
    let losses = 0;
    let falls = 0;
    let tf = 0;
    let dec = 0;
    let pts1 = 0;
    let pts2 = 0;
    let pts4 = 0;
    let pts5 = 0;
    const pinDurations = [];

    for (const b of scopedBouts) {
      const m = String(b.method || '').toUpperCase();
      if (b.result === 'W') {
        wins++;
        if (m === 'FALL' || m === 'F' || m === 'PIN' || m === 'VFA') {
          falls++;
          if (b.durationSec != null && Number(b.durationSec) > 0) {
            pinDurations.push(Number(b.durationSec));
          }
        } else if (m === 'TF' || m === 'VSU' || m === 'VSU1') tf++;
        else if (m === 'DEC' || m === 'VPO' || m === 'VPO1') dec++;
      } else if (b.result === 'L') {
        losses++;
      }
      pts1 += Number(b.pts1 || 0);
      pts2 += Number(b.pts2 || 0);
      pts4 += Number(b.pts4 || 0);
      pts5 += Number(b.pts5 || 0);
    }

    const total = wins + losses;
    const bonusWins = falls + tf;
    const winPct = total > 0 ? ((wins / total) * 100).toFixed(1) : '0.0';
    const bonusPct = wins > 0 ? ((bonusWins / wins) * 100).toFixed(1) : '0.0';
    const fastestPin = pinDurations.length > 0 ? formatDuration(Math.min(...pinDurations)) : '—';
    const avgPin =
      pinDurations.length > 0
        ? formatDuration(pinDurations.reduce((a, c) => a + c, 0) / pinDurations.length)
        : '—';

    const relevantComps = allCompetitions
      .filter((c) => (scopeMode === 'season' ? c.seasonId === selectedSeason : true))
      .filter((c) => {
        if (eventTypeFilter === 'dual') return c.eventType === 'dual';
        if (eventTypeFilter === 'tournament') return c.eventType === 'tournament';
        if (eventTypeFilter === 'conference') return Boolean(c.isConference);
        if (eventTypeFilter === 'postseason') return Boolean(c.isPostseason);
        return true;
      })
      .sort(compareEventsChronological);

    let dualW = 0;
    let dualL = 0;
    let ccW = 0;
    let ccL = 0;

    const eventRollups = relevantComps.map((c) => {
      const evBouts = scopedBouts.filter((b) => b.competitionId === c.id);
      const evW = evBouts.filter((b) => b.result === 'W').length;
      const evL = evBouts.filter((b) => b.result === 'L').length;
      const evBonus = evBouts.filter(
        (b) => b.result === 'W' && ['FALL', 'TF', 'VFA', 'VSU', 'VSU1'].includes(String(b.method || '').toUpperCase())
      ).length;
      if (
        c.eventType === 'dual' &&
        c.teamScoreUs != null &&
        c.teamScoreOpp != null &&
        c.teamScoreUs !== '' &&
        c.teamScoreOpp !== ''
      ) {
        if (Number(c.teamScoreUs) > Number(c.teamScoreOpp)) {
          dualW++;
          if (c.isConference) ccW++;
        } else {
          dualL++;
          if (c.isConference) ccL++;
        }
      }
      return {
        ...c,
        evW,
        evL,
        evBonus,
        evPts2Plus: evBouts.reduce((acc, b) => acc + Number(b.pts2 || 0) + Number(b.pts4 || 0) + Number(b.pts5 || 0), 0)
      };
    });

    return {
      wins,
      losses,
      total,
      winPct,
      falls,
      tf,
      dec,
      bonusWins,
      bonusPct,
      pts1,
      pts2,
      pts4,
      pts5,
      fastestPin,
      avgPin,
      dualW,
      dualL,
      ccW,
      ccL,
      eventRollups
    };
  }, [scopedBouts, allCompetitions, scopeMode, selectedSeason, eventTypeFilter]);

  function toggleSort(field) {
    if (sortBy === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'name' || field === 'fastestPin' || field === 'avgPin' ? 'asc' : 'desc');
    }
  }

  function handleExportStats(format) {
    if (!compiledWrestlers.length) return;
    const headers = [
      'Wrestler',
      'Class',
      'Weight(s)',
      'Overall',
      'Win%',
      'Dual',
      'Tourney',
      'FALL',
      'TF',
      'DEC',
      'Bonus Wins',
      'Bonus%',
      '+1',
      '+2',
      '+4',
      '+5',
      'Avg Pin',
      'Fastest Pin'
    ];
    const sep = format === 'csv' ? ',' : '\t';
    const enc = (v) =>
      format === 'csv' ? `"${String(v ?? '').replace(/"/g, '""')}"` : String(v ?? '');

    const lines = [
      headers.map(enc).join(sep),
      ...compiledWrestlers.map((r) =>
        [
          r.name,
          r.classYear,
          r.weightsLabel,
          `${r.wins}-${r.losses}`,
          `${r.winPct}%`,
          `${r.dualWins}-${r.dualLosses}`,
          `${r.tourneyWins}-${r.tourneyLosses}`,
          r.falls,
          r.tf,
          r.dec,
          r.bonusWins,
          `${r.bonusPct}%`,
          r.pts1,
          r.pts2,
          r.pts4,
          r.pts5,
          r.avgPinLabel || '',
          r.fastestPinLabel || ''
        ]
          .map(enc)
          .join(sep)
      )
    ].join('\n');

    const slug = scopeMode === 'season' ? selectedSeason : 'career';
    downloadTextFile(
      `gettysburg_wwrestling_stats_${slug}.${format}`,
      lines,
      format === 'csv' ? 'text/csv;charset=utf-8;' : 'text/plain;charset=utf-8;'
    );
    onNotify?.(`Exported ${compiledWrestlers.length} wrestler stat lines (${format.toUpperCase()}).`);
  }

  const scopeLabel =
    scopeMode === 'season' ? `${selectedSeason} Season` : 'All-Time Career (Ingested)';
  const sidearmStatsHtml = useMemo(
    () => buildSeasonStatsSidearmHtml(scopeLabel, compiledWrestlers, teamSummary),
    [scopeLabel, compiledWrestlers, teamSummary]
  );

  // ==========================================================================
  // INDESIGN MEET NOTES — TAB-DELIMITED (TSV) REPORT BUILDERS
  // ==========================================================================
  const meetNotesReports = useMemo(() => {
    const formatRecPct = (w, l) => {
      const tot = w + l;
      const pctStr = tot > 0 ? (w / tot).toFixed(3).replace(/^0(?=\.)/, '') : '.000';
      return `${w}-${l} (${pctStr})`;
    };

    const getOrdinalRank = (placeStr) => {
      const m = String(placeStr || '').match(/^(\d+)/);
      return m ? Number(m[1]) : 99;
    };

    const computeCurrentStreakLabel = (orderedBouts) => {
      const nonByes = (orderedBouts || []).filter(
        (b) => b.result === 'W' || b.result === 'L'
      );
      if (!nonByes.length) return '—';
      const lastRes = nonByes[nonByes.length - 1].result;
      let count = 0;
      for (let i = nonByes.length - 1; i >= 0; i--) {
        if (nonByes[i].result === lastRes) count++;
        else break;
      }
      return `${lastRes} ${count}`;
    };

    const seasonAllBouts = allBouts.filter(
      (b) =>
        b.seasonId === selectedSeason &&
        String(b.method || '').toUpperCase() !== 'BYE' &&
        b.result !== 'BYE' &&
        (includeExhibitions || !b.isExhibition)
    );

    const careerAllBouts = allBouts.filter(
      (b) =>
        String(b.method || '').toUpperCase() !== 'BYE' &&
        b.result !== 'BYE' &&
        (includeExhibitions || !b.isExhibition)
    );

    const seasonTourneys = allCompetitions
      .filter((c) => c.seasonId === selectedSeason && c.eventType === 'tournament')
      .sort(compareEventsChronological);

    const placewinnerLines = [];
    for (const tourney of seasonTourneys) {
      const tBouts = seasonAllBouts.filter((b) => b.competitionId === tourney.id);
      const winners = [];
      for (const b of tBouts) {
        const place = inferPlacementFromRound(b.round, b.result);
        if (place) {
          const profile = rosterLookup.get(b.athleteId);
          winners.push({
            rank: getOrdinalRank(place),
            place,
            weight: Number(b.weight) || 999,
            weightStr: String(b.weight || ''),
            name: profile?.name || b.wrestlerName || 'Unknown'
          });
        }
      }
      if (!winners.length) continue;
      winners.sort(
        (a, b) => a.rank - b.rank || a.weight - b.weight || a.name.localeCompare(b.name)
      );
      const dateStr = formatDisplayDateMDY(tourney.date);
      placewinnerLines.push(
        `${tourney.name}${dateStr ? ` (${dateStr})` : ''}\tPlace\tWeight\tWrestler`
      );
      for (const w of winners) {
        placewinnerLines.push(`\t${w.place}\t${w.weightStr} lbs\t${w.name}`);
      }
      placewinnerLines.push('');
    }
    const tournamentPlacewinnersTsv =
      placewinnerLines.join('\n').trim() ||
      `No tournament placewinners recorded for ${selectedSeason}.`;

    const seasonAthMap = new Map();
    const careerAthMap = new Map();

    const ensureProfile = (map, b) => {
      const key = b.athleteId || slugifyId('wrestler', b.wrestlerName);
      if (!map.has(key)) {
        const prof = rosterLookup.get(key);
        map.set(key, {
          athleteId: key,
          name: prof?.name || b.wrestlerName || 'Unknown',
          bouts: [],
          wins: 0,
          losses: 0,
          dualW: 0,
          dualL: 0,
          tourneyW: 0,
          tourneyL: 0,
          confW: 0,
          confL: 0,
          pins: 0,
          tf: 0,
          fastestPin: null,
          byWeight: {}
        });
      }
      return map.get(key);
    };

    const isTeamForfeitPlaceholder = (b) => {
      const rawNameClean = String(b.wrestlerName || '').trim().toLowerCase();
      return (
        rawNameClean === 'forfeit' ||
        rawNameClean === 'unknown' ||
        b.athleteId === 'wrestler_forfeit'
      );
    };

    const ingestBoutIntoProfile = (rec, b) => {
      rec.bouts.push(b);
      const wt = String(b.weight || '');
      if (wt) {
        if (!rec.byWeight[wt]) rec.byWeight[wt] = { w: 0, l: 0 };
        if (b.result === 'W') rec.byWeight[wt].w++;
        else if (b.result === 'L') rec.byWeight[wt].l++;
      }
      const comp = compLookup.get(b.competitionId);
      const isConf = Boolean(comp?.isConference);
      const method = String(b.method || '').toUpperCase();
      const dur =
        b.durationSec != null && Number(b.durationSec) > 0 ? Number(b.durationSec) : null;

      if (b.result === 'W') {
        rec.wins++;
        if (b.eventType === 'dual') rec.dualW++;
        else rec.tourneyW++;
        if (isConf) rec.confW++;

        if (method === 'FALL' || method === 'F' || method === 'PIN') {
          rec.pins++;
          if (dur != null && (!rec.fastestPin || dur < rec.fastestPin.durationSec)) {
            const evLabel =
              b.eventType === 'dual'
                ? `vs. ${b.opponentName || b.competitionName}`
                : `${b.competitionName} (${b.opponentName || 'Opponent'})`;
            rec.fastestPin = {
              durationSec: dur,
              timeStr: formatDuration(dur),
              dateStr: formatDisplayDateMDY(b.date),
              eventOppLabel: evLabel
            };
          }
        } else if (method === 'TF') {
          rec.tf++;
        }
      } else if (b.result === 'L') {
        rec.losses++;
        if (b.eventType === 'dual') rec.dualL++;
        else rec.tourneyL++;
        if (isConf) rec.confL++;
      }
    };

    for (const b of seasonAllBouts) {
      if (isTeamForfeitPlaceholder(b)) continue;
      ingestBoutIntoProfile(ensureProfile(seasonAthMap, b), b);
    }
    for (const b of careerAllBouts) {
      if (isTeamForfeitPlaceholder(b)) continue;
      ingestBoutIntoProfile(ensureProfile(careerAthMap, b), b);
    }

    const seasonProfiles = Array.from(seasonAthMap.values()).map((rec) => {
      rec.bouts.sort(compareBoutsChronological);
      return rec;
    });

    const summarySorted = seasonProfiles
      .slice()
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name));
    const seasonSummaryLines = [
      [
        'Name',
        'Record',
        'Dual Record',
        'Conference Record',
        'Pins',
        'Fastest Pin',
        'Current Streak'
      ].join('\t'),
      ...summarySorted.map((r) => {
        const fastPinCell = r.fastestPin
          ? `${r.fastestPin.timeStr}${
              r.fastestPin.dateStr ? `, ${r.fastestPin.dateStr}` : ''
            } (${r.fastestPin.eventOppLabel})`
          : '—';
        return [
          r.name,
          formatRecPct(r.wins, r.losses),
          formatRecPct(r.dualW, r.dualL),
          formatRecPct(r.confW, r.confL),
          r.pins,
          fastPinCell,
          computeCurrentStreakLabel(r.bouts)
        ].join('\t');
      })
    ];
    const seasonSummaryTsv = seasonSummaryLines.join('\n');

    const allTimedPins = seasonAllBouts
      .filter((b) => {
        const m = String(b.method || '').toUpperCase();
        return (
          b.result === 'W' &&
          (m === 'FALL' || m === 'F' || m === 'PIN') &&
          b.durationSec != null &&
          Number(b.durationSec) > 0
        );
      })
      .map((b) => {
        const prof = rosterLookup.get(b.athleteId);
        const wName = prof?.name || b.wrestlerName || 'Unknown';
        const dur = Number(b.durationSec);
        const dateStr = formatDisplayDateMDY(b.date);
        const oppEvent = `${b.opponentName} / ${b.competitionName}`;
        return {
          durationSec: dur,
          timeStr: formatDuration(dur),
          wrestlerWeight: `${wName}, ${b.weight} lbs`,
          oppEventDate: `${oppEvent}${dateStr ? ` (${dateStr})` : ''}`,
          dateSort: b.date || ''
        };
      })
      .sort((a, b) => a.durationSec - b.durationSec || a.dateSort.localeCompare(b.dateSort));

    const tenthPinSec = allTimedPins.length >= 10 ? allTimedPins[9].durationSec : Infinity;
    const topPinsWithTies = allTimedPins.filter((p) => p.durationSec <= tenthPinSec);
    const fastestPinsLines = [
      ['Time', 'Name, Weight Class', 'Opponent/Event (Date)'].join('\t'),
      ...topPinsWithTies.map((p) => [p.timeStr, p.wrestlerWeight, p.oppEventDate].join('\t'))
    ];
    const fastestPinsTsv =
      topPinsWithTies.length > 0
        ? fastestPinsLines.join('\n')
        : `No timed pins recorded for ${selectedSeason}.`;

    const winsSorted = seasonProfiles
      .filter((r) => r.wins > 0)
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name));
    const totalWinsTsv = [
      ['Name', 'Wins', 'Losses', 'Pct'].join('\t'),
      ...winsSorted.map((r) => {
        const tot = r.wins + r.losses;
        const pct = tot > 0 ? (r.wins / tot).toFixed(3).replace(/^0(?=\.)/, '') : '.000';
        return [r.name, r.wins, r.losses, pct].join('\t');
      })
    ].join('\n');

    const pinsSorted = seasonProfiles
      .filter((r) => r.pins > 0)
      .sort((a, b) => b.pins - a.pins || b.wins - a.wins || a.name.localeCompare(b.name));
    const totalPinsTsv = [
      ['Name', 'Pins'].join('\t'),
      ...pinsSorted.map((r) => [r.name, r.pins].join('\t'))
    ].join('\n');

    const tfSorted = seasonProfiles
      .filter((r) => r.tf > 0)
      .sort((a, b) => b.tf - a.tf || b.wins - a.wins || a.name.localeCompare(b.name));
    const techFallsTsv = [
      ['Name', 'TF'].join('\t'),
      ...tfSorted.map((r) => [r.name, r.tf].join('\t'))
    ].join('\n');

    const breakdownSorted = seasonProfiles
      .slice()
      .sort((a, b) => {
        const aLast = rosterLookup.get(a.athleteId)?.lastName || splitFirstLastName(a.name).lastName || a.name;
        const bLast = rosterLookup.get(b.athleteId)?.lastName || splitFirstLastName(b.name).lastName || b.name;
        return aLast.localeCompare(bLast) || a.name.localeCompare(b.name);
      });
    const breakdownBlocks = breakdownSorted.map((sRec) => {
      const cRec = careerAthMap.get(sRec.athleteId) || sRec;
      const rows = [
        sRec.name,
        ['Weight Class', selectedSeason, 'Career'].join('\t'),
        ...WEIGHT_CLASSES.map((wt) => {
          const sw = sRec.byWeight[wt];
          const cw = cRec.byWeight[wt];
          return [
            `${wt} lbs`,
            sw ? formatRecPct(sw.w, sw.l) : '—',
            cw ? formatRecPct(cw.w, cw.l) : '—'
          ].join('\t');
        }),
        [
          'Overall Record',
          formatRecPct(sRec.wins, sRec.losses),
          formatRecPct(cRec.wins, cRec.losses)
        ].join('\t'),
        [
          'Tournament',
          formatRecPct(sRec.tourneyW, sRec.tourneyL),
          formatRecPct(cRec.tourneyW, cRec.tourneyL)
        ].join('\t'),
        [
          'Duals',
          formatRecPct(sRec.dualW, sRec.dualL),
          formatRecPct(cRec.dualW, cRec.dualL)
        ].join('\t'),
        [
          'Conference',
          formatRecPct(sRec.confW, sRec.confL),
          formatRecPct(cRec.confW, cRec.confL)
        ].join('\t')
      ];
      return rows.join('\n');
    });
    const seasonCareerBreakdownTsv = breakdownBlocks.join('\n\n');

    const combinedAllTsv = [
      `=== TOURNAMENT PLACEWINNERS (${selectedSeason}) ===\n${tournamentPlacewinnersTsv}`,
      `=== SEASON SUMMARY (${selectedSeason}) ===\n${seasonSummaryTsv}`,
      `=== FASTEST PINS — TOP 10 + TIES (${selectedSeason}) ===\n${fastestPinsTsv}`,
      `=== TOTAL WINS (${selectedSeason}) ===\n${totalWinsTsv}`,
      `=== TOTAL PINS (${selectedSeason}) ===\n${totalPinsTsv}`,
      `=== TECHNICAL FALLS (${selectedSeason}) ===\n${techFallsTsv}`,
      `=== SEASON / CAREER RECORDS BREAKDOWN (${selectedSeason}) ===\n${seasonCareerBreakdownTsv}`
    ].join('\n\n');

    return {
      all: { label: 'All 7 Meet Notes Reports (Combined)', tsv: combinedAllTsv },
      placewinners: { label: '1. Tournament Placewinners', tsv: tournamentPlacewinnersTsv },
      summary: { label: '2. Season Summary', tsv: seasonSummaryTsv },
      fastestPins: { label: '3. Fastest Pins (Top 10 + Ties)', tsv: fastestPinsTsv },
      totalWins: { label: '4. Total Wins', tsv: totalWinsTsv },
      totalPins: { label: '5. Total Pins', tsv: totalPinsTsv },
      techFalls: { label: '6. Technical Falls', tsv: techFallsTsv },
      breakdown: { label: '7. Season / Career Weight Breakdown', tsv: seasonCareerBreakdownTsv }
    };
  }, [allBouts, allCompetitions, selectedSeason, includeExhibitions, rosterLookup, compLookup]);

  return (
    <div className="space-y-5">
      {/* TOP CONTROL BAR: SEASON vs CAREER + FILTERS + EXPORTS */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScopeMode('season')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border transition cursor-pointer ${
                scopeMode === 'season'
                  ? 'bg-purple-900 text-white border-purple-900'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              Season Stats
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('career')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border transition cursor-pointer ${
                scopeMode === 'career'
                  ? 'bg-purple-900 text-white border-purple-900'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              Career Rollups
            </button>

            {scopeMode === 'season' && (
              <>
                <label htmlFor="stats-season-select" className="sr-only">
                  Stats Season
                </label>
                <select
                  id="stats-season-select"
                  name="statsSeasonSelect"
                  value={selectedSeason}
                  onChange={(e) => setSelectedSeason(e.target.value)}
                  className="bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 text-xs sm:text-sm font-extrabold text-purple-950"
                >
                  {seasons.map((s) => (
                    <option key={s.seasonId} value={s.seasonId}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportStats('csv')}
              className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold px-2.5 py-1.5 rounded-md cursor-pointer"
            >
              {renderLucideIcon(Download, 'h-3.5 w-3.5')}
              CSV
            </button>
            <button
              type="button"
              onClick={() => handleExportStats('tsv')}
              className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold px-2.5 py-1.5 rounded-md cursor-pointer"
            >
              {renderLucideIcon(Download, 'h-3.5 w-3.5')}
              TSV
            </button>
            <button
              type="button"
              onClick={() => setShowMeetNotesModal(true)}
              className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold px-3 py-1.5 rounded-md cursor-pointer"
            >
              {renderLucideIcon(ClipboardList, 'h-3.5 w-3.5')}
              InDesign Meet Notes (TSV)
            </button>
            <button
              type="button"
              onClick={() => setShowHtmlModal(true)}
              className="bg-purple-900 hover:bg-purple-800 text-white text-xs font-bold px-3 py-1.5 rounded-md cursor-pointer"
            >
              Sidearm HTML
            </button>
          </div>
        </div>

        {/* FILTER ROW */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <label htmlFor="stats-weight-filter" className="font-bold text-slate-500 mr-1.5">
                Weight:
              </label>
              <select
                id="stats-weight-filter"
                name="statsWeightFilter"
                value={weightFilter}
                onChange={(e) => setWeightFilter(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1 font-bold text-slate-800"
              >
                <option value="ALL">All Weights</option>
                {WEIGHT_CLASSES.map((w) => (
                  <option key={w} value={w}>
                    {w} lbs
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="stats-format-filter" className="font-bold text-slate-500 mr-1.5">
                Format:
              </label>
              <select
                id="stats-format-filter"
                name="statsFormatFilter"
                value={eventTypeFilter}
                onChange={(e) => setEventTypeFilter(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1 font-bold text-slate-800"
              >
                <option value="ALL">Duals + Tournaments</option>
                <option value="dual">Duals Only</option>
                <option value="tournament">Tournaments Only</option>
                <option value="conference">Conference Only</option>
                <option value="postseason">Postseason Only</option>
              </select>
            </div>

            <label
              htmlFor="stats-include-exh"
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer"
            >
              <input
                id="stats-include-exh"
                name="statsIncludeExh"
                type="checkbox"
                checked={includeExhibitions}
                onChange={(e) => setIncludeExhibitions(e.target.checked)}
              />
              Include Extra / Exhibition (*) Bouts
            </label>
          </div>

          <div className="relative w-52">
            <label htmlFor="stats-search" className="sr-only">
              Filter stats by wrestler
            </label>
            <input
              id="stats-search"
              name="statsSearch"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search wrestler..."
              className="w-full rounded-md border border-slate-300 pl-7 pr-2.5 py-1 text-xs"
            />
            <span className="absolute left-2 top-1.5 text-slate-400">
              {renderLucideIcon(Search, 'h-3.5 w-3.5')}
            </span>
          </div>
        </div>
      </div>

      {/* TEAM KPI SUMMARY CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-[10px] font-bold uppercase text-slate-500">Dual Record</div>
          <div className="text-xl font-black text-purple-900 mt-0.5">
            {teamSummary.dualW}-{teamSummary.dualL}
          </div>
          <div className="text-[11px] text-slate-500">
            CC: {teamSummary.ccW}-{teamSummary.ccL}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-[10px] font-bold uppercase text-slate-500">Individual Bouts</div>
          <div className="text-xl font-black text-slate-900 mt-0.5">
            {teamSummary.wins}-{teamSummary.losses}
          </div>
          <div className="text-[11px] text-slate-500">{teamSummary.winPct}% Win Rate</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-[10px] font-bold uppercase text-slate-500">Bonus-Point Wins</div>
          <div className="text-xl font-black text-emerald-700 mt-0.5">{teamSummary.bonusWins}</div>
          <div className="text-[11px] text-slate-500">{teamSummary.bonusPct}% of Wins</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-[10px] font-bold uppercase text-slate-500">Win Method Split</div>
          <div className="text-sm font-extrabold text-slate-900 mt-1">
            {teamSummary.falls}F &bull; {teamSummary.tf}TF &bull; {teamSummary.dec}D
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Falls / Techs / Decisions</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-[10px] font-bold uppercase text-slate-500">Scoring Moves</div>
          <div className="text-sm font-extrabold text-slate-900 mt-1">
            {teamSummary.pts1} (+1) &bull; {teamSummary.pts2} (+2)
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {teamSummary.pts4} (+4) &bull; {teamSummary.pts5} (+5)
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-[10px] font-bold uppercase text-slate-500">Pin Clock</div>
          <div className="text-xl font-black text-purple-950 mt-0.5">{teamSummary.fastestPin}</div>
          <div className="text-[11px] text-slate-500">Avg Pin: {teamSummary.avgPin}</div>
        </div>
      </div>

      {/* VIEW TABS: INDIVIDUAL WRESTLER STATS vs EVENT SUMMARY LOG */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('individuals')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
            activeTab === 'individuals'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-300'
          }`}
        >
          Individual Wrestler Statistics ({compiledWrestlers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('team')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
            activeTab === 'team'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-300'
          }`}
        >
          Event-by-Event Team Rollup ({teamSummary.eventRollups.length})
        </button>
      </div>

      {activeTab === 'individuals' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-800 text-white uppercase text-[11px]">
                  <th className="py-2.5 px-2 w-7"></th>
                  <th
                    onClick={() => toggleSort('name')}
                    className="py-2.5 px-3 text-left cursor-pointer hover:text-amber-300"
                  >
                    Wrestler
                  </th>
                  <th className="py-2.5 px-2 text-center">Wt</th>
                  <th
                    onClick={() => toggleSort('wins')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    Overall
                  </th>
                  <th
                    onClick={() => toggleSort('winPct')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    Win%
                  </th>
                  <th
                    onClick={() => toggleSort('dualWins')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    Dual
                  </th>
                  <th
                    onClick={() => toggleSort('tourneyWins')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    Tourney
                  </th>
                  <th
                    onClick={() => toggleSort('falls')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    FALL
                  </th>
                  <th
                    onClick={() => toggleSort('tf')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    TF
                  </th>
                  <th
                    onClick={() => toggleSort('dec')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    DEC
                  </th>
                  <th
                    onClick={() => toggleSort('bonusPct')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    Bonus%
                  </th>
                  <th
                    onClick={() => toggleSort('pts1')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    +1
                  </th>
                  <th
                    onClick={() => toggleSort('pts2')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    +2
                  </th>
                  <th
                    onClick={() => toggleSort('pts4')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    +4
                  </th>
                  <th
                    onClick={() => toggleSort('pts5')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    +5
                  </th>
                  <th
                    onClick={() => toggleSort('avgPin')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    Avg Pin
                  </th>
                  <th
                    onClick={() => toggleSort('fastestPin')}
                    className="py-2.5 px-2 text-center cursor-pointer hover:text-amber-300"
                  >
                    Fast Pin
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {compiledWrestlers.length === 0 ? (
                  <tr>
                    <td colSpan={17} className="py-8 text-center text-slate-500">
                      No bouts match the selected season/filters yet.
                    </td>
                  </tr>
                ) : (
                  compiledWrestlers.map((r) => {
                    const isOpen = Boolean(expandedAthleteIds[r.athleteId]);
                    return (
                      <React.Fragment key={r.athleteId}>
                        <tr
                          onClick={() =>
                            setExpandedAthleteIds((prev) => ({
                              ...prev,
                              [r.athleteId]: !prev[r.athleteId]
                            }))
                          }
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2.5 px-2 text-center font-bold text-purple-950">
                            {isOpen ? '▼' : '▶'}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                            {r.name}
                            {r.classYear && (
                              <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                                ({r.classYear})
                              </span>
                            )}
                            {scopeMode === 'career' && r.seasonsCount > 1 && (
                              <span className="ml-1.5 text-[10px] font-bold bg-emerald-100 text-emerald-900 px-1.5 py-0.5 rounded">
                                {r.seasonsCount}Y
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-center font-bold text-purple-900">
                            {r.weightsLabel}
                          </td>
                          <td className="py-2.5 px-2 text-center font-extrabold text-purple-950">
                            {r.wins}-{r.losses}
                          </td>
                          <td className="py-2.5 px-2 text-center text-slate-700">{r.winPct}%</td>
                          <td className="py-2.5 px-2 text-center text-slate-700">
                            {r.dualWins}-{r.dualLosses}
                          </td>
                          <td className="py-2.5 px-2 text-center text-slate-700">
                            {r.tourneyWins}-{r.tourneyLosses}
                          </td>
                          <td className="py-2.5 px-2 text-center font-bold text-slate-900">
                            {r.falls}
                          </td>
                          <td className="py-2.5 px-2 text-center text-slate-700">{r.tf}</td>
                          <td className="py-2.5 px-2 text-center text-slate-700">{r.dec}</td>
                          <td className="py-2.5 px-2 text-center font-bold text-emerald-700">
                            {r.bonusPct}%
                          </td>
                          <td className="py-2.5 px-2 text-center text-slate-700">{r.pts1}</td>
                          <td className="py-2.5 px-2 text-center text-slate-700">{r.pts2}</td>
                          <td className="py-2.5 px-2 text-center text-slate-700">{r.pts4}</td>
                          <td className="py-2.5 px-2 text-center text-slate-700">{r.pts5}</td>
                          <td className="py-2.5 px-2 text-center font-mono text-slate-700">
                            {r.avgPinLabel || '—'}
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono font-bold text-purple-950">
                            {r.fastestPinLabel || '—'}
                          </td>
                        </tr>

                        {isOpen && (
                          <tr className="bg-slate-50">
                            <td colSpan={17} className="px-4 py-3">
                              <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                                <div className="bg-slate-700 text-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider flex justify-between">
                                  <span>
                                    {r.name} — Bout-by-Bout Log ({r.bouts.length} Bouts)
                                  </span>
                                  <span>
                                    Avg Win Time: {r.avgWinLabel || '—'} &bull; Bonus Wins:{' '}
                                    {r.bonusWins}
                                  </span>
                                </div>
                                <table className="w-full text-xs border-collapse">
                                  <thead>
                                    <tr className="bg-slate-100 border-b border-slate-200 text-[10px] uppercase text-slate-600">
                                      <th className="py-1.5 px-2.5 text-left">Date</th>
                                      <th className="py-1.5 px-2.5 text-left">Event</th>
                                      <th className="py-1.5 px-2 text-center">Wt</th>
                                      <th className="py-1.5 px-2.5 text-left">Round</th>
                                      <th className="py-1.5 px-2.5 text-left">Opponent</th>
                                      <th className="py-1.5 px-2 text-center">W/L</th>
                                      <th className="py-1.5 px-2.5 text-left">Result</th>
                                      <th className="py-1.5 px-2 text-center">+1</th>
                                      <th className="py-1.5 px-2 text-center">+2</th>
                                      <th className="py-1.5 px-2 text-center">+4</th>
                                      <th className="py-1.5 px-2 text-center">+5</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {r.bouts.map((b, bi) => (
                                      <tr key={b.id || bi} className="hover:bg-slate-50">
                                        <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap">
                                          {formatDisplayDateMDY(b.date) || '—'}
                                        </td>
                                        <td className="py-1.5 px-2.5 font-semibold text-slate-800">
                                          {b.competitionName}
                                          {b.isExhibition && (
                                            <span className="ml-1.5 text-[10px] font-bold bg-amber-200 text-amber-950 px-1 py-0 rounded">
                                              EXH
                                            </span>
                                          )}
                                        </td>
                                        <td className="py-1.5 px-2 text-center font-bold text-purple-900">
                                          {b.weight}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-slate-600">
                                          {b.round || '—'}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-slate-900">
                                          <strong>{b.opponentName}</strong>
                                          {b.opponentSchool && (
                                            <span className="text-slate-500">
                                              {' '}
                                              ({b.opponentSchool})
                                            </span>
                                          )}
                                        </td>
                                        <td className="py-1.5 px-2 text-center font-extrabold">
                                          <span
                                            className={
                                              b.result === 'W'
                                                ? 'text-emerald-700'
                                                : 'text-rose-700'
                                            }
                                          >
                                            {b.result}
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-2.5 font-mono font-bold text-purple-950">
                                          {b.scoreDetail}
                                        </td>
                                        <td className="py-1.5 px-2 text-center">{b.pts1 || 0}</td>
                                        <td className="py-1.5 px-2 text-center">{b.pts2 || 0}</td>
                                        <td className="py-1.5 px-2 text-center">{b.pts4 || 0}</td>
                                        <td className="py-1.5 px-2 text-center">{b.pts5 || 0}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-800 text-white uppercase text-[11px]">
                <th className="py-2.5 px-3 text-left">Date</th>
                <th className="py-2.5 px-3 text-left">Event / Opponent</th>
                <th className="py-2.5 px-2 text-center">Type</th>
                <th className="py-2.5 px-3 text-center">Team Score / Finish</th>
                <th className="py-2.5 px-2 text-center">GC Bouts</th>
                <th className="py-2.5 px-2 text-center">Bonus Wins</th>
                <th className="py-2.5 px-2 text-center">2+ Pt Moves</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {teamSummary.eventRollups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    No events found for the active filter.
                  </td>
                </tr>
              ) : (
                teamSummary.eventRollups.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {formatDisplayDateMDY(ev.date) || 'TBD'}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{ev.name}</td>
                    <td className="py-2.5 px-2 text-center text-slate-600">
                      {ev.eventType === 'dual' ? 'Dual' : 'Tourney'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-extrabold text-purple-950">
                      {ev.eventType === 'dual'
                        ? ev.teamScoreUs != null && ev.teamScoreOpp != null
                          ? `${Number(ev.teamScoreUs) > Number(ev.teamScoreOpp) ? 'W' : 'L'}, ${
                              ev.teamScoreUs
                            }-${ev.teamScoreOpp}`
                          : '—'
                        : ev.tournamentFinish || '—'}
                    </td>
                    <td className="py-2.5 px-2 text-center font-bold">
                      {ev.evW}-{ev.evL}
                    </td>
                    <td className="py-2.5 px-2 text-center">{ev.evBonus}</td>
                    <td className="py-2.5 px-2 text-center">{ev.evPts2Plus}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* SIDEARM HTML MODAL */}
      {showHtmlModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-4xl w-full p-5 shadow-2xl space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-purple-950">
                Sidearm Sports Statistics Table HTML ({scopeLabel})
              </h3>
              <button
                type="button"
                onClick={() => setShowHtmlModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>
            <div className="overflow-y-auto flex-1 border border-slate-200 rounded-lg p-4 bg-slate-50">
              <div dangerouslySetInnerHTML={{ __html: sidearmStatsHtml }} />
              <label htmlFor="stats-html-raw" className="sr-only">
                Raw Statistics HTML
              </label>
              <textarea
                id="stats-html-raw"
                name="statsHtmlRaw"
                readOnly
                rows={4}
                value={sidearmStatsHtml}
                className="mt-3 w-full font-mono text-[11px] bg-white border border-slate-300 rounded p-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `gettysburg_wwrestling_stats_${
                      scopeMode === 'season' ? selectedSeason : 'career'
                    }.html`,
                    sidearmStatsHtml,
                    'text/html;charset=utf-8;'
                  )
                }
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
              >
                Download .HTML
              </button>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(sidearmStatsHtml);
                  onNotify?.('Copied Sidearm statistics HTML table to clipboard.');
                }}
                className="px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 text-white cursor-pointer"
              >
                Copy HTML to Clipboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INDESIGN MEET NOTES — TAB-DELIMITED COPY EXPORT MODAL */}
      {showMeetNotesModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-4xl w-full p-5 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-purple-950">
                  InDesign Meet Notes — Tab-Delimited Copy Export ({selectedSeason})
                </h3>
                <p className="text-xs text-slate-500">
                  Select a report tab below and copy clean tab-delimited text directly into Adobe
                  InDesign tables.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMeetNotesModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {Object.entries(meetNotesReports).map(([key, cfg]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveMeetNotesReport(key)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-bold border transition cursor-pointer ${
                    activeMeetNotesReport === key
                      ? 'bg-purple-900 text-white border-purple-900'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {cfg.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-hidden flex flex-col">
              <label htmlFor="meet-notes-tsv" className="sr-only">
                Tab-delimited Meet Notes export
              </label>
              <textarea
                id="meet-notes-tsv"
                name="meetNotesTsv"
                readOnly
                rows={18}
                value={meetNotesReports[activeMeetNotesReport]?.tsv || ''}
                className="w-full flex-1 font-mono text-xs bg-slate-900 text-amber-200 border border-slate-300 rounded-lg p-3.5 whitespace-pre overflow-auto"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `gettysburg_wwrestling_meet_notes_${selectedSeason}_${activeMeetNotesReport}.tsv`,
                    meetNotesReports[activeMeetNotesReport]?.tsv || '',
                    'text/plain;charset=utf-8;'
                  )
                }
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
              >
                Download .TSV
              </button>
              <button
                type="button"
                onClick={async () => {
                  const text = meetNotesReports[activeMeetNotesReport]?.tsv || '';
                  await navigator.clipboard.writeText(text);
                  onNotify?.(
                    `Copied "${meetNotesReports[activeMeetNotesReport]?.label}" TSV to clipboard.`
                  );
                }}
                className="px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 text-white cursor-pointer"
              >
                Copy Tab-Delimited Text
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 9. MASTER DATA & SCHEDULE SECTION
// ============================================================================
function MasterDataSection({
  seasons,
  selectedSeason,
  setSelectedSeason,
  seasonRoster,
  allRoster,
  seasonComps,
  allCompetitions,
  eventSeries,
  masterSection,
  setMasterSection,
  onSaveWrestler,
  onCommitBulkRoster,
  onCarryOverReturners,
  onMergeAthletes,
  onDeleteWrestler,
  onSaveComp,
  onReorderComp,
  onCommitBulkSchedule,
  onMergeSeries,
  onDeleteComp,
  onSaveSeason,
  onNotify
}) {
  const [name, setName] = useState('');
  const [classYear, setClassYear] = useState('Fr.');
  const [weight, setWeight] = useState('103');
  const [height, setHeight] = useState('');
  const [hometown, setHometown] = useState('');
  const [highSchool, setHighSchool] = useState('');
  const [major, setMajor] = useState('');
  const [pronunciation, setPronunciation] = useState('');
  const [aliasesInput, setAliasesInput] = useState('');
  const [overrideLinkId, setOverrideLinkId] = useState('');

  const [bulkLines, setBulkLines] = useState('');
  const [pendingPasteQueue, setPendingPasteQueue] = useState(null);
  const [rosterSearch, setRosterSearch] = useState('');

  const [showCarryOverModal, setShowCarryOverModal] = useState(false);
  const [carryOverSourceSeason, setCarryOverSourceSeason] = useState('');
  const [carryOverSelectedIds, setCarryOverSelectedIds] = useState([]);
  const [carryOverBumpClass, setCarryOverBumpClass] = useState(true);

  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergePrimaryId, setMergePrimaryId] = useState('');
  const [mergeDuplicateId, setMergeDuplicateId] = useState('');

  const [editingCompId, setEditingCompId] = useState('');
  const [compDate, setCompDate] = useState('');
  const [compName, setCompName] = useState('');
  const [eventType, setEventType] = useState('dual');
  const [locationType, setLocationType] = useState('home');
  const [venue, setVenue] = useState('');
  const [startingWeight, setStartingWeight] = useState('103');
  const [isConference, setIsConference] = useState(false);
  const [isPostseason, setIsPostseason] = useState(false);
  const [overrideSeriesId, setOverrideSeriesId] = useState('');

  const [bulkScheduleLines, setBulkScheduleLines] = useState('');
  const [pendingScheduleQueue, setPendingScheduleQueue] = useState(null);

  const [showSeriesMergeModal, setShowSeriesMergeModal] = useState(false);
  const [seriesPrimaryId, setSeriesPrimaryId] = useState('');
  const [seriesDuplicateId, setSeriesDuplicateId] = useState('');

  const [newSeasonId, setNewSeasonId] = useState('');
  const [tdPoints, setTdPoints] = useState(2);

  const singleMatchPreview = useMemo(() => {
    if (!name.trim()) return null;
    return resolveAthleteIdentity(name, allRoster);
  }, [name, allRoster]);

  const singleSeriesPreview = useMemo(() => {
    if (!compName.trim()) return null;
    return resolveCanonicalEventSeries(compName, eventType, eventSeries);
  }, [compName, eventType, eventSeries]);

  const seriesUsageCounts = useMemo(() => {
    const counts = {};
    for (const c of allCompetitions) {
      if (c.canonicalEventId) {
        counts[c.canonicalEventId] = (counts[c.canonicalEventId] || 0) + 1;
      }
    }
    return counts;
  }, [allCompetitions]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return seasonRoster;
    return seasonRoster.filter(
      (w) =>
        String(w.name || '').toLowerCase().includes(q) ||
        String(w.displayWeight || '').includes(q) ||
        String(w.hometown || '').toLowerCase().includes(q) ||
        String(w.highSchool || '').toLowerCase().includes(q) ||
        String(w.major || '').toLowerCase().includes(q)
    );
  }, [seasonRoster, rosterSearch]);

  const availableCarryOverWrestlers = useMemo(() => {
    const src =
      carryOverSourceSeason ||
      seasons.find((s) => s.seasonId !== selectedSeason)?.seasonId ||
      '';
    if (!src) return [];
    return allRoster
      .filter(
        (w) =>
          Array.isArray(w.seasons) &&
          w.seasons.includes(src) &&
          !(w.seasons || []).includes(selectedSeason)
      )
      .sort((a, b) => Number(a.weight || 999) - Number(b.weight || 999));
  }, [allRoster, seasons, selectedSeason, carryOverSourceSeason]);

  function openCarryOverDialog() {
    const defaultSrc = seasons.find((s) => s.seasonId !== selectedSeason)?.seasonId || '';
    setCarryOverSourceSeason(defaultSrc);
    const eligible = allRoster
      .filter(
        (w) =>
          Array.isArray(w.seasons) &&
          w.seasons.includes(defaultSrc) &&
          !(w.seasons || []).includes(selectedSeason)
      )
      .map((w) => w.id);
    setCarryOverSelectedIds(eligible);
    setShowCarryOverModal(true);
  }

  function loadWrestlerIntoForm(w) {
    setName(w.name || '');
    setClassYear(w.displayClassYear || w.classYear || 'Fr.');
    setWeight(w.displayWeight || w.weight || '103');
    setHeight(w.height || '');
    setHometown(w.hometown || '');
    setHighSchool(w.highSchool || '');
    setMajor(w.major || '');
    setPronunciation(w.pronunciation || '');
    setAliasesInput((w.aliases || []).join(', '));
    setOverrideLinkId(w.id);
  }

  async function handleWrestlerSubmit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    const resolved = overrideLinkId
      ? { athlete: allRoster.find((r) => r.id === overrideLinkId) }
      : resolveAthleteIdentity(name, allRoster);
    const existing = resolved?.athlete || null;
    const mergedSeasons = Array.from(new Set([...(existing?.seasons || []), selectedSeason]));
    const extraAliases = aliasesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    await onSaveWrestler({
      ...(existing || {}),
      id: existing?.id || slugifyId('wrestler', name),
      name: existing?.name || name.trim(),
      classYear,
      weight,
      height: height.trim(),
      hometown: hometown.trim(),
      highSchool: highSchool.trim(),
      major: major.trim(),
      pronunciation: pronunciation.trim(),
      seasons: mergedSeasons,
      aliases: [...(existing?.aliases || []), ...extraAliases, name.trim()]
    });
    setName('');
    setHeight('');
    setHometown('');
    setHighSchool('');
    setMajor('');
    setPronunciation('');
    setAliasesInput('');
    setOverrideLinkId('');
  }

  async function handlePrepareBulkPaste() {
    const lines = String(bulkLines || '')
      .replace(/\r/g, '')
      .split('\n')
      .filter((line) => line.trim().length > 0);
    if (!lines.length) return;

    const staged = [];
    lines.forEach((line, idx) => {
      const cols = line.includes('\t')
        ? line.split('\t')
        : line.includes('|')
        ? line.split('|')
        : line.split(',');

      const rawName = (cols[0] || '').trim();
      if (!rawName) return;

      if (
        idx === 0 &&
        /^(name|wrestler|athlete|full\s*name)$/i.test(rawName) &&
        /^(class|yr|year|wt|weight)/i.test((cols[1] || '').trim())
      ) {
        return;
      }

      const identity = resolveAthleteIdentity(rawName, allRoster);
      staged.push({
        key: `${idx}_${rawName}`,
        name: rawName,
        classYear: (cols[1] || '').trim(),
        weight: normalizeWeightValue(cols[2]),
        height: (cols[3] || '').trim(),
        hometown: (cols[4] || '').trim(),
        highSchool: (cols[5] || '').trim(),
        major: (cols[6] || '').trim(),
        pronunciation: (cols[7] || '').trim(),
        matchType: identity.matchType,
        matchedAthlete: identity.athlete,
        linkToAthleteId: identity.athlete?.id || ''
      });
    });

    if (!staged.length) return;
    const hasFuzzy = staged.some((r) => r.matchType === 'fuzzy');
    if (hasFuzzy) {
      setPendingPasteQueue(staged);
    } else {
      await onCommitBulkRoster(staged);
      setBulkLines('');
    }
  }

  function handleExportRoster(format) {
    if (!filteredRoster.length) return;
    const headers = [
      'Name',
      'Class',
      'Weight Class',
      'Height',
      'Hometown',
      'High School',
      'Major',
      'Pronunciation'
    ];
    const sep = format === 'csv' ? ',' : '\t';
    const enc = (v) =>
      format === 'csv' ? `"${String(v ?? '').replace(/"/g, '""')}"` : String(v ?? '');
    const rows = [
      headers.map(enc).join(sep),
      ...filteredRoster.map((w) =>
        [
          w.name,
          w.displayClassYear || '',
          w.displayWeight || '',
          w.height || '',
          w.hometown || '',
          w.highSchool || '',
          w.major || '',
          w.pronunciation || ''
        ]
          .map(enc)
          .join(sep)
      )
    ].join('\n');
    downloadTextFile(
      `gettysburg_wwrestling_roster_${selectedSeason}.${format}`,
      rows,
      format === 'csv' ? 'text/csv;charset=utf-8;' : 'text/plain;charset=utf-8;'
    );
    onNotify?.(`Exported ${filteredRoster.length} wrestlers (${format.toUpperCase()}).`);
  }

  function loadCompIntoForm(c) {
    setEditingCompId(c.id || '');
    setCompDate(c.date || '');
    setCompName(c.name || '');
    setEventType(c.eventType || 'dual');
    setLocationType(c.locationType || 'home');
    setVenue(c.venue || '');
    setStartingWeight(c.startingWeight || '103');
    setIsConference(Boolean(c.isConference));
    setIsPostseason(Boolean(c.isPostseason));
    setOverrideSeriesId(c.canonicalEventId || '');
  }

  function resetCompForm() {
    setEditingCompId('');
    setCompDate('');
    setCompName('');
    setEventType('dual');
    setLocationType('home');
    setVenue('');
    setStartingWeight('103');
    setIsConference(false);
    setIsPostseason(false);
    setOverrideSeriesId('');
  }

  async function handleCompSubmit(e) {
    e.preventDefault();
    if (!compName.trim()) return;
    const existingComp = editingCompId
      ? seasonComps.find((c) => c.id === editingCompId) ||
        allCompetitions.find((c) => c.id === editingCompId) ||
        {}
      : {};
    await onSaveComp(
      {
        ...existingComp,
        ...(editingCompId ? { id: editingCompId } : {}),
        seasonId: selectedSeason,
        date: compDate,
        name: compName.trim(),
        eventType,
        locationType,
        venue: venue.trim(),
        startingWeight,
        isConference,
        isPostseason
      },
      overrideSeriesId || null
    );
    resetCompForm();
  }

  async function handlePrepareBulkSchedule() {
    const lines = String(bulkScheduleLines || '')
      .replace(/\r/g, '')
      .split('\n')
      .filter((l) => l.trim().length > 0);
    if (!lines.length) return;

    const staged = [];
    lines.forEach((line, idx) => {
      const cols = line.includes('\t')
        ? line.split('\t')
        : line.includes('|')
        ? line.split('|')
        : line.split(',');

      const col0 = (cols[0] || '').trim();
      const col1 = (cols[1] || '').trim();
      if (!col0 && !col1) return;

      if (
        idx === 0 &&
        /^(date|day)$/i.test(col0) &&
        /^(event|opponent|meet|title|name)/i.test(col1)
      ) {
        return;
      }

      const rawDate = col0;
      const rawEvent = col1 || col0;
      const rawType = (cols[2] || '').trim().toLowerCase();
      const rawSite = (cols[3] || '').trim().toLowerCase();
      const venueCol = (cols[4] || '').trim();
      const startWtCol = (cols[5] || '').trim();
      const ccCol = (cols[6] || '').trim().toLowerCase();
      const postCol = (cols[7] || '').trim().toLowerCase();

      let inferredType = 'dual';
      if (rawType.startsWith('tour') || rawType === 't') {
        inferredType = 'tournament';
      } else if (rawType.startsWith('dual') || rawType === 'd') {
        inferredType = 'dual';
      } else if (
        /(invitational|invite|open|classic|championship|championships|regional|regionals|ncaa|quad|tri)/i.test(
          rawEvent
        )
      ) {
        inferredType = 'tournament';
      }

      let inferredSite = 'home';
      if (rawSite.startsWith('a') || /^at\s+/i.test(rawEvent)) inferredSite = 'away';
      else if (rawSite.startsWith('n') || inferredType === 'tournament') inferredSite = 'neutral';
      else if (rawSite.startsWith('h') || /^vs\.?\s+/i.test(rawEvent)) inferredSite = 'home';

      const isConf =
        ['y', 'yes', 'true', '1', 'cc', 'conf'].includes(ccCol) ||
        /centennial/i.test(rawEvent);
      const isPost =
        ['y', 'yes', 'true', '1', 'post'].includes(postCol) ||
        /(championship|regional|ncaa)/i.test(rawEvent);

      const resolvedSeries = resolveCanonicalEventSeries(rawEvent, inferredType, eventSeries);
      staged.push({
        key: `${idx}_${rawEvent}`,
        date: normalizeScheduleDate(rawDate, selectedSeason),
        name: rawEvent,
        eventType: inferredType,
        locationType: inferredSite,
        venue: venueCol,
        startingWeight: startWtCol ? normalizeWeightValue(startWtCol) : '103',
        isConference: isConf,
        isPostseason: isPost,
        matchType: resolvedSeries.matchType,
        matchedSeries: resolvedSeries.series,
        canonicalTitle: resolvedSeries.canonicalTitle,
        linkToSeriesId: resolvedSeries.series?.id || ''
      });
    });

    if (!staged.length) return;
    if (staged.some((r) => r.matchType === 'fuzzy')) {
      setPendingScheduleQueue(staged);
    } else {
      await onCommitBulkSchedule(staged);
      setBulkScheduleLines('');
    }
  }

  async function handleSeasonSubmit(e) {
    e.preventDefault();
    if (!newSeasonId.trim()) return;
    await onSaveSeason({
      seasonId: newSeasonId.trim(),
      label: newSeasonId.trim(),
      tdPoints: Number(tdPoints),
      weightClasses: WEIGHT_CLASSES,
      isActive: false
    });
    setNewSeasonId('');
  }

  return (
    <div className="space-y-5">
      {/* PILLAR TOOLBAR WITH SEASON SELECTOR + SUB-TABS */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'roster', label: `Season Roster (${seasonRoster.length})`, icon: Users },
            { id: 'schedule', label: `Schedule & Events (${seasonComps.length})`, icon: Calendar },
            { id: 'seasons', label: `Seasons & Rulesets (${seasons.length})`, icon: Flag }
          ].map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => setMasterSection(sub.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border transition cursor-pointer ${
                masterSection === sub.id
                  ? 'bg-purple-900 text-white border-purple-900'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {renderLucideIcon(sub.icon, 'h-4 w-4')}
              {sub.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="master-season-select" className="text-xs font-bold uppercase text-slate-500">
            Season:
          </label>
          <select
            id="master-season-select"
            name="masterSeasonSelect"
            value={selectedSeason}
            onChange={(e) => setSelectedSeason(e.target.value)}
            className="bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 text-xs sm:text-sm font-bold text-purple-950"
          >
            {seasons.map((s) => (
              <option key={s.seasonId} value={s.seasonId}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ================================================================= */}
      {/* ROSTER SUB-SECTION                                                */}
      {/* ================================================================= */}
      {masterSection === 'roster' && (
        <>
          <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              <strong className="text-slate-900">Cross-Season Identity Linking:</strong> Wrestlers
              keep one permanent career ID across seasons while tracking per-season weight &amp;
              class snapshots (103–207 lbs).
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={openCarryOverDialog}
                className="inline-flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 text-xs font-bold px-3 py-1.5 rounded-md transition cursor-pointer"
              >
                {renderLucideIcon(UserPlus, 'h-3.5 w-3.5 text-amber-700')}
                Carry Over Returners
              </button>
              <button
                type="button"
                onClick={() => {
                  setMergePrimaryId(allRoster[0]?.id || '');
                  setMergeDuplicateId(allRoster[1]?.id || '');
                  setShowMergeModal(true);
                }}
                disabled={allRoster.length < 2}
                className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 border border-slate-300 text-xs font-bold px-3 py-1.5 rounded-md transition cursor-pointer"
              >
                {renderLucideIcon(GitMerge, 'h-3.5 w-3.5')}
                Merge Duplicate Athlete
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                    Paste Roster from Excel / Sheets
                  </h2>
                  <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded">
                    8-COL TSV
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Copy 8 columns directly from Excel/Sheets (automatically matches returning
                  wrestlers across seasons):
                </p>
                <div className="bg-slate-900 text-amber-300 rounded-md px-2.5 py-2 text-[11px] font-mono overflow-x-auto whitespace-nowrap">
                  Name &rarr; Class &rarr; Wt &rarr; Ht &rarr; Hometown &rarr; High School &rarr;
                  Major &rarr; Pronunciation
                </div>
                <label htmlFor="roster-bulk-paste" className="sr-only">
                  Paste Roster TSV
                </label>
                <textarea
                  id="roster-bulk-paste"
                  name="rosterBulkPaste"
                  rows={5}
                  value={bulkLines}
                  onChange={(e) => setBulkLines(e.target.value)}
                  placeholder={
                    'Elena Vance\tJr.\t124\t5-5\tGettysburg, Pa.\tGettysburg Area\tBiology\tVANSS\nMaya Lin\tSo.\t138\t5-7\tHershey, Pa.\tHershey\tEnvironmental Studies\tLIN'
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono whitespace-pre overflow-x-auto"
                />
                <button
                  type="button"
                  onClick={handlePrepareBulkPaste}
                  className="w-full bg-purple-900 hover:bg-purple-800 text-white font-bold text-xs py-2.5 rounded-md transition cursor-pointer"
                >
                  Import &amp; Link Rows to {selectedSeason}
                </button>
              </div>

              <form
                onSubmit={handleWrestlerSubmit}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Add / Edit Single Wrestler ({selectedSeason})
                </h3>
                <div>
                  <label htmlFor="wrestler-full-name" className="block text-xs font-bold text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    id="wrestler-full-name"
                    name="wrestlerFullName"
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setOverrideLinkId('');
                    }}
                    placeholder="e.g., Elena Vance"
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                  />
                  {singleMatchPreview && singleMatchPreview.athlete && (
                    <div className="mt-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] text-emerald-950 flex items-center justify-between gap-2">
                      <span>
                        {singleMatchPreview.matchType === 'exact'
                          ? 'Linked to existing athlete:'
                          : 'Possible returning athlete:'}{' '}
                        <strong>{singleMatchPreview.athlete.name}</strong> (
                        {(singleMatchPreview.athlete.seasons || []).join(', ')})
                      </span>
                      {singleMatchPreview.matchType === 'fuzzy' && (
                        <button
                          type="button"
                          onClick={() => {
                            setOverrideLinkId(singleMatchPreview.athlete.id);
                            loadWrestlerIntoForm(singleMatchPreview.athlete);
                          }}
                          className="underline font-bold text-emerald-800 shrink-0 cursor-pointer"
                        >
                          Use Profile
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="wrestler-class-year" className="block text-xs font-bold text-slate-700 mb-1">
                      Class
                    </label>
                    <select
                      id="wrestler-class-year"
                      name="wrestlerClassYear"
                      value={classYear}
                      onChange={(e) => setClassYear(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      {['Fr.', 'So.', 'Jr.', 'Sr.', 'Gr.'].map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="wrestler-weight" className="block text-xs font-bold text-slate-700 mb-1">
                      Weight
                    </label>
                    <select
                      id="wrestler-weight"
                      name="wrestlerWeight"
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      {WEIGHT_CLASSES.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="wrestler-height" className="block text-xs font-bold text-slate-700 mb-1">
                      Height
                    </label>
                    <input
                      id="wrestler-height"
                      name="wrestlerHeight"
                      type="text"
                      value={height}
                      onChange={(e) => setHeight(e.target.value)}
                      placeholder="5-5"
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="wrestler-hometown" className="block text-xs font-bold text-slate-700 mb-1">
                      Hometown
                    </label>
                    <input
                      id="wrestler-hometown"
                      name="wrestlerHometown"
                      type="text"
                      value={hometown}
                      onChange={(e) => setHometown(e.target.value)}
                      placeholder="Gettysburg, Pa."
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="wrestler-high-school" className="block text-xs font-bold text-slate-700 mb-1">
                      High School
                    </label>
                    <input
                      id="wrestler-high-school"
                      name="wrestlerHighSchool"
                      type="text"
                      value={highSchool}
                      onChange={(e) => setHighSchool(e.target.value)}
                      placeholder="Gettysburg Area"
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="wrestler-major" className="block text-xs font-bold text-slate-700 mb-1">
                      Major
                    </label>
                    <input
                      id="wrestler-major"
                      name="wrestlerMajor"
                      type="text"
                      value={major}
                      onChange={(e) => setMajor(e.target.value)}
                      placeholder="Biology"
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="wrestler-pronunciation" className="block text-xs font-bold text-slate-700 mb-1">
                      Pronunciation
                    </label>
                    <input
                      id="wrestler-pronunciation"
                      name="wrestlerPronunciation"
                      type="text"
                      value={pronunciation}
                      onChange={(e) => setPronunciation(e.target.value)}
                      placeholder="VANSS"
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="wrestler-aliases" className="block text-xs font-bold text-slate-700 mb-1">
                    Extra Track/Flo Aliases (comma-separated)
                  </label>
                  <input
                    id="wrestler-aliases"
                    name="wrestlerAliases"
                    type="text"
                    value={aliasesInput}
                    onChange={(e) => setAliasesInput(e.target.value)}
                    placeholder="Optional spelling variants"
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs py-2.5 rounded-md transition cursor-pointer"
                >
                  Save Wrestler
                </button>
              </form>
            </div>

            <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                    {selectedSeason} Roster ({filteredRoster.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Click any row to edit &bull; Career Athletes in DB: {allRoster.length}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-44">
                    <label htmlFor="roster-search-filter" className="sr-only">
                      Filter roster
                    </label>
                    <input
                      id="roster-search-filter"
                      name="rosterSearchFilter"
                      type="text"
                      value={rosterSearch}
                      onChange={(e) => setRosterSearch(e.target.value)}
                      placeholder="Filter roster..."
                      className="w-full rounded-md border border-slate-300 pl-7 pr-2.5 py-1.5 text-xs"
                    />
                    <span className="absolute left-2 top-2 text-slate-400">
                      {renderLucideIcon(Search, 'h-3.5 w-3.5')}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleExportRoster('txt')}
                    className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold px-2.5 py-1.5 rounded-md cursor-pointer"
                  >
                    {renderLucideIcon(Download, 'h-3.5 w-3.5')}
                    TXT
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportRoster('tsv')}
                    className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold px-2.5 py-1.5 rounded-md cursor-pointer"
                  >
                    {renderLucideIcon(Download, 'h-3.5 w-3.5')}
                    TSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportRoster('csv')}
                    className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold px-2.5 py-1.5 rounded-md cursor-pointer"
                  >
                    {renderLucideIcon(Download, 'h-3.5 w-3.5')}
                    CSV
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 uppercase text-slate-500">
                      <th className="py-2 px-2 text-left">Name</th>
                      <th className="py-2 px-1.5 text-center">Class</th>
                      <th className="py-2 px-1.5 text-center">Wt</th>
                      <th className="py-2 px-1.5 text-center">Ht</th>
                      <th className="py-2 px-2 text-left">Hometown</th>
                      <th className="py-2 px-2 text-left">High School</th>
                      <th className="py-2 px-2 text-left">Major</th>
                      <th className="py-2 px-2 text-left">Pronunciation</th>
                      <th className="py-2 px-1.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRoster.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-slate-500">
                          No wrestlers added for {selectedSeason} yet.
                        </td>
                      </tr>
                    ) : (
                      filteredRoster.map((w) => (
                        <tr
                          key={w.id}
                          onClick={() => loadWrestlerIntoForm(w)}
                          className="hover:bg-purple-50/40 cursor-pointer"
                        >
                          <td className="py-2.5 px-2 font-bold text-slate-900 whitespace-nowrap">
                            {w.name}
                            {(w.seasons || []).length > 1 && (
                              <span
                                className="ml-1.5 text-[10px] font-bold bg-emerald-100 text-emerald-900 px-1.5 py-0.5 rounded"
                                title={`Seasons: ${w.seasons.join(', ')}`}
                              >
                                {w.seasons.length}Y
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-1.5 text-center text-slate-600">
                            {w.displayClassYear || '—'}
                          </td>
                          <td className="py-2.5 px-1.5 text-center font-extrabold text-purple-900">
                            {w.displayWeight || '—'}
                          </td>
                          <td className="py-2.5 px-1.5 text-center text-slate-600 whitespace-nowrap">
                            {w.height || '—'}
                          </td>
                          <td className="py-2.5 px-2 text-slate-700">{w.hometown || '—'}</td>
                          <td className="py-2.5 px-2 text-slate-600">{w.highSchool || '—'}</td>
                          <td className="py-2.5 px-2 text-slate-600">{w.major || '—'}</td>
                          <td className="py-2.5 px-2 italic text-slate-500">
                            {w.pronunciation || '—'}
                          </td>
                          <td
                            className="py-2.5 px-1.5 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => onDeleteWrestler(w.id)}
                              className="inline-flex items-center gap-1 text-rose-700 hover:text-rose-900 font-semibold px-1.5 py-1 rounded hover:bg-rose-50 cursor-pointer"
                            >
                              {renderLucideIcon(Trash2, 'h-3.5 w-3.5')}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ================================================================= */}
      {/* SCHEDULE SUB-SECTION                                              */}
      {/* ================================================================= */}
      {masterSection === 'schedule' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              <strong className="text-slate-900">Canonical Event Series &amp; Opponents:</strong>{' '}
              Annual tournaments and dual opponents link automatically across seasons ({eventSeries.length}{' '}
              canonical series tracked).
            </div>
            <button
              type="button"
              onClick={() => {
                setSeriesPrimaryId(eventSeries[0]?.id || '');
                setSeriesDuplicateId(eventSeries[1]?.id || '');
                setShowSeriesMergeModal(true);
              }}
              disabled={eventSeries.length < 2}
              className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 border border-slate-300 text-xs font-bold px-3 py-1.5 rounded-md transition cursor-pointer"
            >
              {renderLucideIcon(GitMerge, 'h-3.5 w-3.5')}
              Merge Event Series
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                    Mass Schedule Importer
                  </h2>
                  <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded">
                    TSV / TAB
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Paste rows from Excel/Sheets (trailing columns optional — auto-infers Dual vs.
                  Tournament &amp; Canonical Event Series):
                </p>
                <div className="bg-slate-900 text-amber-300 rounded-md px-2.5 py-2 text-[11px] font-mono overflow-x-auto whitespace-nowrap">
                  Date &rarr; Event / Opponent &rarr; Type &rarr; Site &rarr; Venue &rarr; Start Wt
                  &rarr; CC &rarr; Post
                </div>
                <label htmlFor="schedule-bulk-paste" className="sr-only">
                  Paste Schedule TSV
                </label>
                <textarea
                  id="schedule-bulk-paste"
                  name="scheduleBulkPaste"
                  rows={5}
                  value={bulkScheduleLines}
                  onChange={(e) => setBulkScheduleLines(e.target.value)}
                  placeholder={
                    '11/7/2026\tGettysburg Women’s Open\tTournament\tHome\tBream Gym\t\tNo\tNo\n11/14/2026\tvs. Johns Hopkins\tDual\tHome\tBream Gym\t103\tYes\tNo'
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono whitespace-pre overflow-x-auto"
                />
                <button
                  type="button"
                  onClick={handlePrepareBulkSchedule}
                  className="w-full bg-purple-900 hover:bg-purple-800 text-white font-bold text-xs py-2.5 rounded-md transition cursor-pointer"
                >
                  Import &amp; Link Schedule to {selectedSeason}
                </button>
              </div>

              <form
                onSubmit={handleCompSubmit}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {editingCompId
                      ? `Edit Scheduled Event (${selectedSeason})`
                      : `Add Single Event (${selectedSeason})`}
                  </h3>
                  {editingCompId && (
                    <button
                      type="button"
                      onClick={resetCompForm}
                      className="text-[11px] font-bold text-slate-500 hover:text-purple-900 underline cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
                <div>
                  <label htmlFor="comp-name" className="block text-xs font-bold text-slate-700 mb-1">
                    Event / Opponent Name *
                  </label>
                  <input
                    id="comp-name"
                    name="compName"
                    type="text"
                    value={compName}
                    onChange={(e) => {
                      setCompName(e.target.value);
                      setOverrideSeriesId('');
                    }}
                    placeholder="e.g., vs. Johns Hopkins or NCAA Women’s Regional"
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                  />
                  {singleSeriesPreview && (
                    <div className="mt-1.5 rounded-md bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[11px] text-slate-700 space-y-1">
                      <div>
                        Canonical Series:{' '}
                        <strong className="text-purple-950">
                          {overrideSeriesId
                            ? eventSeries.find((s) => s.id === overrideSeriesId)?.title
                            : singleSeriesPreview.series?.title ||
                              singleSeriesPreview.canonicalTitle}
                        </strong>
                      </div>
                      {eventSeries.length > 0 && (
                        <>
                          <label htmlFor="comp-series-override" className="sr-only">
                            Link to Canonical Series
                          </label>
                          <select
                            id="comp-series-override"
                            name="compSeriesOverride"
                            value={overrideSeriesId}
                            onChange={(e) => setOverrideSeriesId(e.target.value)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                          >
                            <option value="">
                              Auto:{' '}
                              {singleSeriesPreview.series?.title ||
                                singleSeriesPreview.canonicalTitle}
                            </option>
                            {eventSeries.map((s) => (
                              <option key={s.id} value={s.id}>
                                Link to: {s.title}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="comp-date" className="block text-xs font-bold text-slate-700 mb-1">
                      Date
                    </label>
                    <input
                      id="comp-date"
                      name="compDate"
                      type="date"
                      value={compDate}
                      onChange={(e) => setCompDate(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="comp-event-type" className="block text-xs font-bold text-slate-700 mb-1">
                      Type
                    </label>
                    <select
                      id="comp-event-type"
                      name="compEventType"
                      value={eventType}
                      onChange={(e) => setEventType(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                    >
                      <option value="dual">Dual Meet</option>
                      <option value="tournament">Tournament</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="comp-location-type" className="block text-xs font-bold text-slate-700 mb-1">
                      Site
                    </label>
                    <select
                      id="comp-location-type"
                      name="compLocationType"
                      value={locationType}
                      onChange={(e) => setLocationType(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                    >
                      <option value="home">Home</option>
                      <option value="away">Away</option>
                      <option value="neutral">Neutral</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="comp-starting-weight" className="block text-xs font-bold text-slate-700 mb-1">
                      Dual Starting Wt
                    </label>
                    <select
                      id="comp-starting-weight"
                      name="compStartingWeight"
                      value={startingWeight}
                      onChange={(e) => setStartingWeight(e.target.value)}
                      disabled={eventType !== 'dual'}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
                    >
                      {WEIGHT_CLASSES.map((w) => (
                        <option key={w} value={w}>
                          {w} lbs
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="comp-venue" className="block text-xs font-bold text-slate-700 mb-1">
                    Venue
                  </label>
                  <input
                    id="comp-venue"
                    name="compVenue"
                    type="text"
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    placeholder="e.g., Bream Gym / Gettysburg, Pa."
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>

                <div className="flex items-center gap-5 pt-1 text-xs font-semibold text-slate-700">
                  <label htmlFor="comp-is-conference" className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      id="comp-is-conference"
                      name="compIsConference"
                      type="checkbox"
                      checked={isConference}
                      onChange={(e) => setIsConference(e.target.checked)}
                    />
                    Conference
                  </label>
                  <label htmlFor="comp-is-postseason" className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      id="comp-is-postseason"
                      name="compIsPostseason"
                      type="checkbox"
                      checked={isPostseason}
                      onChange={(e) => setIsPostseason(e.target.checked)}
                    />
                    Postseason
                  </label>
                </div>

                <button
                  type="submit"
                  className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs py-2.5 rounded-md transition cursor-pointer"
                >
                  {editingCompId ? 'Update Event' : `Add Event to ${selectedSeason}`}
                </button>
              </form>
            </div>

            <div className="lg:col-span-8 space-y-6">
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                    {selectedSeason} Schedule ({seasonComps.length} Events)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Click any row to edit date, site, or Conference / Postseason flags
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 uppercase text-slate-500">
                        <th className="py-2 px-2 text-left">Date</th>
                        <th className="py-2 px-1.5 text-center">Order</th>
                        <th className="py-2 px-3 text-left">Event / Opponent</th>
                        <th className="py-2 px-3 text-left">Canonical Series</th>
                        <th className="py-2 px-2 text-center">Type</th>
                        <th className="py-2 px-2 text-center">Site</th>
                        <th className="py-2 px-2 text-center">Start</th>
                        <th className="py-2 px-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {seasonComps.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-6 text-center text-slate-500">
                            No scheduled events for {selectedSeason} yet.
                          </td>
                        </tr>
                      ) : (
                        seasonComps.map((c) => {
                          const sameDayGroup = seasonComps.filter(
                            (item) => (item.date || '') === (c.date || '')
                          );
                          const posInDay = sameDayGroup.findIndex((item) => item.id === c.id);
                          const hasSameDayPeers = sameDayGroup.length > 1;
                          const isEditing = editingCompId === c.id;
                          return (
                            <tr
                              key={c.id}
                              onClick={() => loadCompIntoForm(c)}
                              className={
                                isEditing
                                  ? 'bg-amber-50/80 cursor-pointer'
                                  : 'hover:bg-purple-50/40 cursor-pointer'
                              }
                            >
                              <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">
                                {c.date || 'TBD'}
                              </td>
                              <td
                                className="py-2.5 px-1.5 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {hasSameDayPeers ? (
                                  <div className="inline-flex items-center gap-1 bg-amber-50 border border-amber-300 rounded px-1.5 py-0.5">
                                    <span className="text-[11px] font-extrabold text-amber-950">
                                      #{posInDay + 1}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={posInDay === 0}
                                      onClick={() => onReorderComp?.(c.id, 'up')}
                                      title="Move earlier on this date"
                                      className="text-slate-700 hover:text-purple-900 disabled:opacity-30 font-bold px-0.5 cursor-pointer"
                                    >
                                      ↑
                                    </button>
                                    <button
                                      type="button"
                                      disabled={posInDay === sameDayGroup.length - 1}
                                      onClick={() => onReorderComp?.(c.id, 'down')}
                                      title="Move later on this date"
                                      className="text-slate-700 hover:text-purple-900 disabled:opacity-30 font-bold px-0.5 cursor-pointer"
                                    >
                                      ↓
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {c.name}
                                {c.isConference && (
                                  <span className="ml-2 text-[10px] font-bold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded">
                                    CONF
                                  </span>
                                )}
                                {c.isPostseason && (
                                  <span className="ml-1.5 text-[10px] font-bold bg-purple-100 text-purple-900 px-1.5 py-0.5 rounded">
                                    POST
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {c.canonicalEventTitle || '—'}
                              </td>
                              <td className="py-2.5 px-2 text-center text-slate-600">
                                {c.eventType === 'dual' ? 'Dual' : 'Tourney'}
                              </td>
                              <td className="py-2.5 px-2 text-center uppercase text-slate-600">
                                {c.locationType}
                              </td>
                              <td className="py-2.5 px-2 text-center font-semibold text-slate-700">
                                {c.eventType === 'dual' ? c.startingWeight : '—'}
                              </td>
                              <td
                                className="py-2.5 px-2 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingCompId === c.id) resetCompForm();
                                    onDeleteComp(c.id);
                                  }}
                                  className="inline-flex items-center gap-1 text-rose-700 hover:text-rose-900 font-semibold px-2 py-1 rounded hover:bg-rose-50 cursor-pointer"
                                >
                                  {renderLucideIcon(Trash2, 'h-3.5 w-3.5')}
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
                  Canonical Event Series &amp; Opponents Registry ({eventSeries.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 uppercase text-slate-500">
                        <th className="py-2 px-3 text-left">Canonical Title</th>
                        <th className="py-2 px-2 text-center">Category</th>
                        <th className="py-2 px-2 text-center">Seasons Logged</th>
                        <th className="py-2 px-3 text-left">Linked Aliases</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {eventSeries.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-500">
                            Series populate automatically as you add or import schedule events.
                          </td>
                        </tr>
                      ) : (
                        eventSeries.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-bold text-slate-900">{s.title}</td>
                            <td className="py-2 px-2 text-center text-slate-600">
                              {s.eventType === 'dual' ? 'Dual Opponent' : 'Tournament'}
                            </td>
                            <td className="py-2 px-2 text-center font-bold text-purple-900">
                              {seriesUsageCounts[s.id] || 0}
                            </td>
                            <td className="py-2 px-3 text-slate-500">
                              {(s.aliases || []).join(', ')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SEASONS & RULESETS SUB-SECTION                                    */}
      {/* ================================================================= */}
      {masterSection === 'seasons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSeasonSubmit}
            className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3"
          >
            <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
              Add Season / Era Ruleset
            </h2>
            <div>
              <label htmlFor="new-season-id" className="block text-xs font-bold text-slate-700 mb-1">
                Season ID (e.g., 2024-25) *
              </label>
              <input
                id="new-season-id"
                name="newSeasonId"
                type="text"
                value={newSeasonId}
                onChange={(e) => setNewSeasonId(e.target.value)}
                placeholder="2024-25"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="new-season-td-points" className="block text-xs font-bold text-slate-700 mb-1">
                Takedown Points
              </label>
              <select
                id="new-season-td-points"
                name="newSeasonTdPoints"
                value={tdPoints}
                onChange={(e) => setTdPoints(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value={2}>2-Point Takedown (Women&apos;s Standard)</option>
                <option value={3}>3-Point Takedown (Custom Era)</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full bg-purple-900 hover:bg-purple-800 text-white font-bold text-sm py-2.5 rounded-md transition cursor-pointer"
            >
              Save Season Ruleset
            </button>
          </form>

          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900 mb-4">
              Configured Seasons
            </h2>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 px-3 text-left">Season</th>
                  <th className="py-2 px-3 text-center">TD Value</th>
                  <th className="py-2 px-3 text-left">Weight Classes (lbs)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {seasons.map((s) => (
                  <tr key={s.seasonId}>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{s.label}</td>
                    <td className="py-2.5 px-3 text-center text-xs font-semibold">
                      {s.tdPoints} pts
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      {(s.weightClasses || WEIGHT_CLASSES).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALS: FUZZY ROSTER, FUZZY SCHEDULE, CARRY-OVER, MERGE           */}
      {/* ================================================================= */}
      {pendingPasteQueue && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-purple-950">
                  Confirm Cross-Season Athlete Matches ({selectedSeason})
                </h3>
                <p className="text-xs text-slate-500">
                  Review probable returning athletes before saving to prevent duplicate career IDs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingPasteQueue(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 uppercase text-slate-500">
                    <th className="py-2 px-2 text-left">Pasted Name</th>
                    <th className="py-2 px-2 text-center">Wt / Cl</th>
                    <th className="py-2 px-2 text-left">Identity Resolution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingPasteQueue.map((row, idx) => (
                    <tr key={row.key}>
                      <td className="py-2 px-2 font-bold text-slate-900">{row.name}</td>
                      <td className="py-2 px-2 text-center text-slate-600">
                        {row.weight} / {row.classYear || '—'}
                      </td>
                      <td className="py-2 px-2">
                        <label htmlFor={`paste-link-${row.key}`} className="sr-only">
                          Link athlete for {row.name}
                        </label>
                        <select
                          id={`paste-link-${row.key}`}
                          name={`pasteLink_${row.key}`}
                          value={row.linkToAthleteId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPendingPasteQueue((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, linkToAthleteId: val } : item
                              )
                            );
                          }}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                        >
                          <option value="">Create New Career Athlete ({row.name})</option>
                          {allRoster.map((a) => (
                            <option key={a.id} value={a.id}>
                              Link to {a.name} ({(a.seasons || []).join(', ')})
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setPendingPasteQueue(null)}
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onCommitBulkRoster(pendingPasteQueue);
                  setPendingPasteQueue(null);
                  setBulkLines('');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 text-white cursor-pointer"
              >
                {renderLucideIcon(Check, 'h-3.5 w-3.5')}
                Confirm &amp; Import Roster
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingScheduleQueue && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-purple-950">
                  Confirm Canonical Event Series ({selectedSeason})
                </h3>
                <p className="text-xs text-slate-500">
                  Link recurring tournaments and dual opponents to existing career series.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingScheduleQueue(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 uppercase text-slate-500">
                    <th className="py-2 px-2 text-left">Date</th>
                    <th className="py-2 px-2 text-left">Pasted Event</th>
                    <th className="py-2 px-2 text-left">Canonical Series</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingScheduleQueue.map((row, idx) => (
                    <tr key={row.key}>
                      <td className="py-2 px-2 text-slate-600">{row.date || 'TBD'}</td>
                      <td className="py-2 px-2 font-bold text-slate-900">{row.name}</td>
                      <td className="py-2 px-2">
                        <label htmlFor={`sched-link-${row.key}`} className="sr-only">
                          Link series for {row.name}
                        </label>
                        <select
                          id={`sched-link-${row.key}`}
                          name={`schedLink_${row.key}`}
                          value={row.linkToSeriesId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPendingScheduleQueue((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, linkToSeriesId: val } : item
                              )
                            );
                          }}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                        >
                          <option value="">
                            Create New Series: {row.canonicalTitle || row.name}
                          </option>
                          {eventSeries.map((s) => {
                            const displayTitle =
                              s.title ||
                              (Array.isArray(s.aliases) && s.aliases[0]) ||
                              String(s.id || '')
                                .replace(/^series_/, '')
                                .replace(/_/g, ' ');
                            return (
                              <option key={s.id} value={s.id}>
                                Link to: {displayTitle}
                              </option>
                            );
                          })}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setPendingScheduleQueue(null)}
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const queueSnapshot = [...pendingScheduleQueue];
                  setPendingScheduleQueue(null);
                  setBulkScheduleLines('');
                  await onCommitBulkSchedule(queueSnapshot);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 text-white cursor-pointer"
              >
                {renderLucideIcon(Check, 'h-3.5 w-3.5')}
                Confirm &amp; Import Schedule
              </button>
            </div>
          </div>
        </div>
      )}

      {showCarryOverModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-xl w-full p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-purple-950">
                Carry Over Returning Wrestlers to {selectedSeason}
              </h3>
              <button
                type="button"
                onClick={() => setShowCarryOverModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <label htmlFor="carry-over-source-season" className="font-bold text-slate-700">
                  From Season:
                </label>
                <select
                  id="carry-over-source-season"
                  name="carryOverSourceSeason"
                  value={carryOverSourceSeason}
                  onChange={(e) => {
                    const nextSrc = e.target.value;
                    setCarryOverSourceSeason(nextSrc);
                    const nextIds = allRoster
                      .filter(
                        (w) =>
                          Array.isArray(w.seasons) &&
                          w.seasons.includes(nextSrc) &&
                          !(w.seasons || []).includes(selectedSeason)
                      )
                      .map((w) => w.id);
                    setCarryOverSelectedIds(nextIds);
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1 font-bold"
                >
                  {seasons
                    .filter((s) => s.seasonId !== selectedSeason)
                    .map((s) => (
                      <option key={s.seasonId} value={s.seasonId}>
                        {s.label}
                      </option>
                    ))}
                </select>
              </div>
              <label
                htmlFor="carry-over-bump-class"
                className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer"
              >
                <input
                  id="carry-over-bump-class"
                  name="carryOverBumpClass"
                  type="checkbox"
                  checked={carryOverBumpClass}
                  onChange={(e) => setCarryOverBumpClass(e.target.checked)}
                />
                Advance Class Year (Fr. &rarr; So., etc.)
              </label>
            </div>

            <div className="overflow-y-auto flex-1 border border-slate-200 rounded-lg divide-y divide-slate-100">
              {availableCarryOverWrestlers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No additional wrestlers available from {carryOverSourceSeason}.
                </div>
              ) : (
                availableCarryOverWrestlers.map((w) => {
                  const checked = carryOverSelectedIds.includes(w.id);
                  return (
                    <label
                      key={w.id}
                      htmlFor={`carry-over-${w.id}`}
                      className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <input
                          id={`carry-over-${w.id}`}
                          name={`carryOver_${w.id}`}
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setCarryOverSelectedIds((prev) => [...prev, w.id]);
                            } else {
                              setCarryOverSelectedIds((prev) => prev.filter((id) => id !== w.id));
                            }
                          }}
                        />
                        <strong className="text-slate-900">{w.name}</strong>
                      </span>
                      <span className="text-slate-500">
                        {w.weight} lbs &bull; {w.classYear || '—'}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCarryOverModal(false)}
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!carryOverSelectedIds.length}
                onClick={async () => {
                  await onCarryOverReturners(carryOverSelectedIds, carryOverBumpClass);
                  setShowCarryOverModal(false);
                }}
                className="px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 disabled:opacity-40 text-white cursor-pointer"
              >
                Carry Over {carryOverSelectedIds.length} Wrestlers
              </button>
            </div>
          </div>
        </div>
      )}

      {showMergeModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-purple-950">Merge Duplicate Athlete</h3>
              <button
                type="button"
                onClick={() => setShowMergeModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="merge-primary-id" className="block font-bold text-slate-700 mb-1">
                  Keep Primary Profile
                </label>
                <select
                  id="merge-primary-id"
                  name="mergePrimaryId"
                  value={mergePrimaryId}
                  onChange={(e) => setMergePrimaryId(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-2"
                >
                  {allRoster.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({(a.seasons || []).join(', ')})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="merge-duplicate-id" className="block font-bold text-slate-700 mb-1">
                  Merge &amp; Remove Duplicate
                </label>
                <select
                  id="merge-duplicate-id"
                  name="mergeDuplicateId"
                  value={mergeDuplicateId}
                  onChange={(e) => setMergeDuplicateId(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-2"
                >
                  {allRoster.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({(a.seasons || []).join(', ')})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMergeModal(false)}
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!mergePrimaryId || !mergeDuplicateId || mergePrimaryId === mergeDuplicateId}
                onClick={async () => {
                  await onMergeAthletes(mergePrimaryId, mergeDuplicateId);
                  setShowMergeModal(false);
                }}
                className="px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 disabled:opacity-40 text-white cursor-pointer"
              >
                Merge Profiles
              </button>
            </div>
          </div>
        </div>
      )}

      {showSeriesMergeModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-purple-950">Merge Event Series</h3>
              <button
                type="button"
                onClick={() => setShowSeriesMergeModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="series-primary-id" className="block font-bold text-slate-700 mb-1">
                  Keep Canonical Series
                </label>
                <select
                  id="series-primary-id"
                  name="seriesPrimaryId"
                  value={seriesPrimaryId}
                  onChange={(e) => setSeriesPrimaryId(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-2"
                >
                  {eventSeries.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="series-duplicate-id" className="block font-bold text-slate-700 mb-1">
                  Merge Variant Series Into Primary
                </label>
                <select
                  id="series-duplicate-id"
                  name="seriesDuplicateId"
                  value={seriesDuplicateId}
                  onChange={(e) => setSeriesDuplicateId(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-2"
                >
                  {eventSeries.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSeriesMergeModal(false)}
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  !seriesPrimaryId || !seriesDuplicateId || seriesPrimaryId === seriesDuplicateId
                }
                onClick={async () => {
                  await onMergeSeries(seriesPrimaryId, seriesDuplicateId);
                  setShowSeriesMergeModal(false);
                }}
                className="px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 disabled:opacity-40 text-white cursor-pointer"
              >
                Merge Series
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 6. PILLAR 2: MATCH & TOURNAMENT INGESTION (FLO CSV + TRACK DUAL SHEET)
// ============================================================================
function MatchIngestionSection({
  seasons,
  selectedSeason,
  setSelectedSeason,
  seasonComps,
  allRoster,
  existingBouts,
  onSaveFloTournament,
  onEnrichTournamentTrack,
  onSaveTrackDual,
  onGoToSchedule
}) {
  const [ingestMode, setIngestMode] = useState('dual');

  const duals = useMemo(
    () => seasonComps.filter((c) => c.eventType === 'dual'),
    [seasonComps]
  );
  const tournaments = useMemo(
    () => seasonComps.filter((c) => c.eventType === 'tournament'),
    [seasonComps]
  );

  const [selectedDualId, setSelectedDualId] = useState('');
  const [dualRawText, setDualRawText] = useState('');
  const [gettysburgSide, setGettysburgSide] = useState('auto');
  const [manualDedUs, setManualDedUs] = useState(0);
  const [manualDedOpp, setManualDedOpp] = useState(0);
  const [manualDedNote, setManualDedNote] = useState('Unsportsmanlike conduct');
  const [manualTbOverride, setManualTbOverride] = useState('auto');
  const [savingDual, setSavingDual] = useState(false);

  const activeDual = useMemo(
    () => duals.find((d) => d.id === selectedDualId) || duals[0] || null,
    [duals, selectedDualId]
  );

  const parsedDualPreview = useMemo(() => {
    if (!dualRawText.trim()) return null;
    try {
      const trimmed = dualRawText.trim();
      const hasTrackSheetHeaders =
        /(?:^|\n)\s*Wrestlers\s*(?:\n|$)/i.test(trimmed) ||
        /(?:^|\n)\s*Period 1\s*(?:\n|$)/i.test(trimmed);
      const looksLikePlainBoxScore =
        !hasTrackSheetHeaders &&
        /(?:^|\n)[ \t]*\*?(?:103|110|117|124|131|138|145|160|180|207)(?:[ \t]*[:\-–\.][ \t]*|[ \t]+)\S+/.test(
          trimmed
        );
      if (looksLikePlainBoxScore) {
        return parsePlainTextDualBoxScore(dualRawText, {
          allRoster,
          opponentNameHint: activeDual?.name || ''
        });
      }
      return parseTrackDualScoreSheet(dualRawText, {
        allRoster,
        gettysburgSide
      });
    } catch (err) {
      return { error: err?.message || 'Unable to parse Dual Score Sheet / Box Score.' };
    }
  }, [dualRawText, allRoster, gettysburgSide, activeDual]);

  useEffect(() => {
    if (parsedDualPreview && !parsedDualPreview.error) {
      setManualDedUs(parsedDualPreview.teamDeductionUs || 0);
      setManualDedOpp(parsedDualPreview.teamDeductionOpp || 0);
      setManualTbOverride('auto');
      if (parsedDualPreview.teamDeductionNote) {
        setManualDedNote(parsedDualPreview.teamDeductionNote);
      }
    }
  }, [parsedDualPreview]);

  const rawAdjustedTeamScoreUs = useMemo(() => {
    if (!parsedDualPreview || parsedDualPreview.error) return 0;
    const rawBoutSum = parsedDualPreview.bouts
      .filter((b) => !b.isExhibition)
      .reduce((acc, b) => acc + Number(b.teamPtsFor || 0), 0);
    return Math.max(0, rawBoutSum - (Number(manualDedUs) || 0));
  }, [parsedDualPreview, manualDedUs]);

  const rawAdjustedTeamScoreOpp = useMemo(() => {
    if (!parsedDualPreview || parsedDualPreview.error) return 0;
    const rawBoutSum = parsedDualPreview.bouts
      .filter((b) => !b.isExhibition)
      .reduce((acc, b) => acc + Number(b.teamPtsAgainst || 0), 0);
    return Math.max(0, rawBoutSum - (Number(manualDedOpp) || 0));
  }, [parsedDualPreview, manualDedOpp]);

  const tiebreakerEvaluation = useMemo(() => {
    if (!parsedDualPreview || parsedDualPreview.error) return null;
    if (rawAdjustedTeamScoreUs !== rawAdjustedTeamScoreOpp) return null;
    const oppLabel =
      activeDual?.name?.replace(/^(vs\.?|at|@)\s+/i, '').trim() ||
      parsedDualPreview.opponentCode ||
      'Opponent';
    const autoEval = evaluateWomensDualTiebreaker(parsedDualPreview.bouts, oppLabel, {
      dedUs: manualDedUs,
      dedOpp: manualDedOpp
    });
    const resolvedWinner =
      manualTbOverride === 'us' || manualTbOverride === 'opp'
        ? manualTbOverride
        : autoEval.winner;
    return {
      ...autoEval,
      winner: resolvedWinner,
      summaryText: `${autoEval.criterionLabel} — ${autoEval.detail}`
    };
  }, [
    parsedDualPreview,
    rawAdjustedTeamScoreUs,
    rawAdjustedTeamScoreOpp,
    activeDual,
    manualDedUs,
    manualDedOpp,
    manualTbOverride
  ]);

  const effectiveTeamScoreUs =
    rawAdjustedTeamScoreUs + (tiebreakerEvaluation?.winner === 'us' ? 1 : 0);
  const effectiveTeamScoreOpp =
    rawAdjustedTeamScoreOpp + (tiebreakerEvaluation?.winner === 'opp' ? 1 : 0);

  async function handleCommitDualSheet() {
    if (!activeDual || !parsedDualPreview || parsedDualPreview.error || !parsedDualPreview.bouts.length) {
      return;
    }
    setSavingDual(true);
    try {
      await onSaveTrackDual({
        competition: activeDual,
        parsedBouts: parsedDualPreview.bouts,
        teamScoreUs: effectiveTeamScoreUs,
        teamScoreOpp: effectiveTeamScoreOpp,
        teamDeductionUs: Number(manualDedUs) || 0,
        teamDeductionOpp: Number(manualDedOpp) || 0,
        teamDeductionNote:
          (Number(manualDedUs) || 0) > 0 || (Number(manualDedOpp) || 0) > 0
            ? manualDedNote
            : '',
        tiebreakerWinner: tiebreakerEvaluation?.winner || '',
        tiebreakerCriterion: tiebreakerEvaluation?.summaryText || ''
      });
    } finally {
      setSavingDual(false);
    }
  }

  const [selectedCompId, setSelectedCompId] = useState('');
  const [targetSchool, setTargetSchool] = useState('Gettysburg');
  const [csvRawText, setCsvRawText] = useState('');
  const [csvFileName, setCsvFileName] = useState('');
  const [tourneyFinish, setTourneyFinish] = useState('');
  const [tourneyTeamPts, setTourneyTeamPts] = useState('');
  const [parseError, setParseError] = useState('');
  const [saving, setSaving] = useState(false);

  const [trackTourneyRawText, setTrackTourneyRawText] = useState('');
  const [manualPairOverrides, setManualPairOverrides] = useState({});
  const [enrichingTrack, setEnrichingTrack] = useState(false);

  const activeComp = useMemo(
    () => tournaments.find((t) => t.id === selectedCompId) || tournaments[0] || null,
    [tournaments, selectedCompId]
  );

  useEffect(() => {
    if (activeComp) {
      setTourneyFinish(activeComp.tournamentFinish || '');
      setTourneyTeamPts(
        activeComp.tournamentTeamPts != null ? String(activeComp.tournamentTeamPts) : ''
      );
      setTrackTourneyRawText('');
      setManualPairOverrides({});
    }
  }, [activeComp?.id]);

  const savedEventBouts = useMemo(() => {
    const targetId = ingestMode === 'dual' ? activeDual?.id : activeComp?.id;
    if (!targetId) return [];
    return existingBouts.filter((b) => b.competitionId === targetId);
  }, [existingBouts, ingestMode, activeDual, activeComp]);

  const parsedPreview = useMemo(() => {
    if (!csvRawText.trim()) return null;
    try {
      const trimmed = csvRawText.trim();
      const looksLikeTrackSummary =
        /(?:^|\n)\s*Team\s*:?/i.test(trimmed) ||
        /\)\s+(?:over|def\.?)\s+.+\([^()]+\)\s*\([^()]+\)/i.test(trimmed);
      if (looksLikeTrackSummary) {
        return parseTrackWrestlingTournamentSummary(csvRawText, {
          targetSchool,
          allRoster
        });
      }
      return parseFloWrestlingTournamentCsv(csvRawText, {
        targetSchool,
        allRoster
      });
    } catch (err) {
      return { error: err?.message || 'Unable to parse tournament bouts.' };
    }
  }, [csvRawText, targetSchool, allRoster]);

  function handleCsvFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    setParseError('');
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCsvRawText(String(ev.target?.result || ''));
    };
    reader.readAsText(file);
  }

  async function handleCommitFloCsv() {
    if (!activeComp || !parsedPreview || parsedPreview.error || !parsedPreview.bouts.length) {
      return;
    }
    setSaving(true);
    setParseError('');
    try {
      await onSaveFloTournament({
        competition: activeComp,
        parsedBouts: parsedPreview.bouts,
        tournamentFinish: tourneyFinish.trim(),
        tournamentTeamPts: tourneyTeamPts
      });
    } catch (err) {
      setParseError(err?.message || 'Failed to save bouts.');
    } finally {
      setSaving(false);
    }
  }

  const parsedTrackTourneyPreview = useMemo(() => {
    if (!trackTourneyRawText.trim()) return null;
    try {
      const base = parseTrackTournamentScoreSheet(trackTourneyRawText, {
        allRoster,
        existingEventBouts: savedEventBouts
      });
      if (base.error) return base;

      const mergedEntries = base.gettysburgEntries.map((entry) => {
        const overrideId = manualPairOverrides[entry.entryIndex];
        if (!overrideId) return entry;
        if (overrideId === '__skip__') {
          return { ...entry, matchedBout: null, matchConfidence: 'skipped' };
        }
        const manualBout = savedEventBouts.find((b) => b.id === overrideId) || null;
        return {
          ...entry,
          matchedBout: manualBout,
          matchConfidence: manualBout ? 'manual' : 'unmatched'
        };
      });

      return {
        ...base,
        gettysburgEntries: mergedEntries,
        matchedCount: mergedEntries.filter((m) => m.matchedBout).length,
        unmatchedCount: mergedEntries.filter((m) => !m.matchedBout && m.matchConfidence !== 'skipped')
          .length
      };
    } catch (err) {
      return { error: err?.message || 'Unable to parse TrackWrestling Tournament Score Sheet.' };
    }
  }, [trackTourneyRawText, allRoster, savedEventBouts, manualPairOverrides]);

  async function handleCommitTrackTourneyEnrich() {
    if (
      !activeComp ||
      !parsedTrackTourneyPreview ||
      parsedTrackTourneyPreview.error ||
      !parsedTrackTourneyPreview.matchedCount
    ) {
      return;
    }
    setEnrichingTrack(true);
    try {
      await onEnrichTournamentTrack({
        competition: activeComp,
        matchedPairs: parsedTrackTourneyPreview.gettysburgEntries
      });
      setTrackTourneyRawText('');
      setManualPairOverrides({});
    } finally {
      setEnrichingTrack(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* TOP BAR: INGESTION MODE TABS + SEASON SELECTOR */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setIngestMode('dual')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border transition cursor-pointer ${
              ingestMode === 'dual'
                ? 'bg-purple-900 text-white border-purple-900'
                : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            {renderLucideIcon(ClipboardList, 'h-4 w-4')}
            Dual Meet Score Sheet (TrackWrestling)
          </button>

          <button
            type="button"
            onClick={() => setIngestMode('tournament')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border transition cursor-pointer ${
              ingestMode === 'tournament'
                ? 'bg-purple-900 text-white border-purple-900'
                : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            {renderLucideIcon(FileSpreadsheet, 'h-4 w-4')}
            Tournament (Flo CSV / Track Summary)
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="ingest-season-select" className="text-xs font-bold uppercase text-slate-500">
            Season:
          </label>
          <select
            id="ingest-season-select"
            name="ingestSeasonSelect"
            value={selectedSeason}
            onChange={(e) => setSelectedSeason(e.target.value)}
            className="bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 text-xs sm:text-sm font-bold text-purple-950"
          >
            {seasons.map((s) => (
              <option key={s.seasonId} value={s.seasonId}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ================================================================= */}
      {/* MODE 1: TRACKWRESTLING DUAL PRINT SCORE SHEET                     */}
      {/* ================================================================= */}
      {ingestMode === 'dual' ? (
        duals.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-purple-950 font-bold text-sm">
              {renderLucideIcon(AlertTriangle, 'h-4 w-4 text-amber-600')}
              No Dual Meets Found on {selectedSeason} Schedule
            </div>
            <p className="text-xs text-slate-600">
              Add at least one Dual Meet on your {selectedSeason} schedule first so TrackWrestling
              Print Score Sheet bouts bind to a scheduled dual.
            </p>
            <button
              type="button"
              onClick={onGoToSchedule}
              className="inline-flex items-center gap-1.5 bg-purple-900 hover:bg-purple-800 text-white text-xs font-bold px-4 py-2 rounded-md cursor-pointer"
            >
              Open Schedule Manager
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                Paste TrackWrestling Dual Score Sheet
              </h2>

              <div>
                <label htmlFor="ingest-dual-select" className="block text-xs font-bold text-slate-700 mb-1">
                  Target Dual Meet ({selectedSeason})
                </label>
                <select
                  id="ingest-dual-select"
                  name="ingestDualSelect"
                  value={activeDual?.id || ''}
                  onChange={(e) => setSelectedDualId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900"
                >
                  {duals.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.date ? `${d.date} — ` : ''}
                      {d.name}
                      {d.teamScoreUs != null && d.teamScoreOpp != null
                        ? ` (${d.teamScoreUs}-${d.teamScoreOpp})`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ingest-gettysburg-side" className="block text-xs font-bold text-slate-700 mb-1">
                  Gettysburg Column Position
                </label>
                <select
                  id="ingest-gettysburg-side"
                  name="ingestGettysburgSide"
                  value={gettysburgSide}
                  onChange={(e) => setGettysburgSide(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="auto">Auto-Detect (GETT Header / Roster Match)</option>
                  <option value="left">Top / Left Wrestler Column (GETT First)</option>
                  <option value="right">Bottom / Right Wrestler Column (GETT Second)</option>
                </select>
              </div>

              <div>
                <label htmlFor="ingest-dual-raw" className="block text-xs font-bold text-slate-700 mb-1">
                  Paste Print Score Sheet or Box Score Lines
                </label>
                <textarea
                  id="ingest-dual-raw"
                  name="ingestDualRaw"
                  rows={10}
                  value={dualRawText}
                  onChange={(e) => setDualRawText(e.target.value)}
                  placeholder={
                    'Option A — TrackWrestling Print Score Sheet\nOption B — Plain-Text Dual Box Score:\n103: Wrestler Name (GC) dec. Opponent Name (OPP), 6-2\n110: Wrestler Name (GC) pinned Opponent Name (OPP), 2:34\n*117: Exhibition Bout (GC) tech. fall Opponent (OPP), 10-0'
                  }
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-[11px] font-mono whitespace-pre overflow-x-auto"
                />
              </div>

              {parsedDualPreview?.error && (
                <div className="bg-rose-50 border border-rose-300 text-rose-900 rounded-md p-2.5 text-xs">
                  {parsedDualPreview.error}
                </div>
              )}

              {parsedDualPreview && !parsedDualPreview.error && (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2 text-xs">
                  <div className="font-bold text-slate-800">
                    Team Point Deductions (Unsportsmanlike / Bench)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="ingest-ded-us" className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        GC Deducted Pts
                      </label>
                      <input
                        id="ingest-ded-us"
                        name="ingestDedUs"
                        type="number"
                        min={0}
                        max={10}
                        value={manualDedUs}
                        onChange={(e) => setManualDedUs(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label htmlFor="ingest-ded-opp" className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        {parsedDualPreview.opponentCode || 'OPP'} Deducted Pts
                      </label>
                      <input
                        id="ingest-ded-opp"
                        name="ingestDedOpp"
                        type="number"
                        min={0}
                        max={10}
                        value={manualDedOpp}
                        onChange={(e) => setManualDedOpp(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-bold"
                      />
                    </div>
                  </div>
                  {(manualDedUs > 0 || manualDedOpp > 0) && (
                    <div>
                      <label htmlFor="ingest-ded-note" className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        Deduction Reason
                      </label>
                      <input
                        id="ingest-ded-note"
                        name="ingestDedNote"
                        type="text"
                        value={manualDedNote}
                        onChange={(e) => setManualDedNote(e.target.value)}
                        placeholder="e.g., Unsportsmanlike conduct"
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                    </div>
                  )}
                </div>
              )}

              {tiebreakerEvaluation && (
                <div className="bg-purple-50 border border-purple-300 rounded-md p-3 space-y-2 text-xs text-purple-950">
                  <div className="font-extrabold">
                    Women&apos;s Dual Tiebreaker Triggered ({rawAdjustedTeamScoreUs}-
                    {rawAdjustedTeamScoreOpp} Tie)
                  </div>
                  <div className="text-[11px] font-semibold">
                    {tiebreakerEvaluation.summaryText} (+1 team point)
                  </div>
                  <div>
                    <label htmlFor="ingest-tb-override" className="block text-[11px] font-semibold text-purple-900 mb-0.5">
                      Tiebreaker Winner Override
                    </label>
                    <select
                      id="ingest-tb-override"
                      name="ingestTbOverride"
                      value={manualTbOverride}
                      onChange={(e) => setManualTbOverride(e.target.value)}
                      className="w-full rounded border border-purple-300 bg-white px-2 py-1 text-xs font-bold"
                    >
                      <option value="auto">
                        Auto (
                        {tiebreakerEvaluation.winner === 'us'
                          ? 'Gettysburg +1'
                          : `${parsedDualPreview.opponentCode} +1`}
                        )
                      </option>
                      <option value="us">Award Tiebreaker (+1) to Gettysburg</option>
                      <option value="opp">
                        Award Tiebreaker (+1) to {parsedDualPreview.opponentCode}
                      </option>
                    </select>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={
                  savingDual ||
                  !parsedDualPreview ||
                  Boolean(parsedDualPreview.error) ||
                  !parsedDualPreview.bouts.length
                }
                onClick={handleCommitDualSheet}
                className="w-full bg-purple-900 hover:bg-purple-800 disabled:opacity-40 text-white font-bold text-xs py-2.5 rounded-md transition cursor-pointer"
              >
                {savingDual
                  ? 'Saving Dual Bouts...'
                  : `Save ${parsedDualPreview?.bouts?.length || 0} Bouts (${effectiveTeamScoreUs}-${effectiveTeamScoreOpp})`}
              </button>
            </div>

            <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
              {parsedDualPreview && !parsedDualPreview.error ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                        Parsed Dual Box Score &amp; Telemetry Preview
                      </h2>
                      <p className="text-xs text-slate-500">
                        {parsedDualPreview.standardCount} Varsity Bouts &bull;{' '}
                        {parsedDualPreview.exhibitionCount} Extra / Exhibition (*) Bouts
                      </p>
                    </div>
                    <div className="bg-purple-950 text-white px-4 py-2 rounded-lg border-b-2 border-amber-400 text-right">
                      <div className="text-[10px] uppercase tracking-wider text-fuchsia-300 font-bold">
                        Dual Team Score
                      </div>
                      <div className="text-base font-black">
                        GETT {effectiveTeamScoreUs} &ndash;{' '}
                        {parsedDualPreview.opponentCode} {effectiveTeamScoreOpp}
                      </div>
                      {(manualDedUs > 0 || manualDedOpp > 0) && (
                        <div className="text-[10px] text-amber-200">
                          Includes -{manualDedUs} GC / -{manualDedOpp}{' '}
                          {parsedDualPreview.opponentCode} ({manualDedNote})
                        </div>
                      )}
                      {tiebreakerEvaluation && (
                        <div className="text-[10px] text-fuchsia-200">
                          Tiebreaker {tiebreakerEvaluation.criterionCode} (+1{' '}
                          {tiebreakerEvaluation.winner === 'us'
                            ? 'GETT'
                            : parsedDualPreview.opponentCode}
                          )
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 uppercase text-slate-500">
                          <th className="py-2 px-2 text-center">Wt</th>
                          <th className="py-2 px-3 text-left">Gettysburg</th>
                          <th className="py-2 px-3 text-left">Opponent</th>
                          <th className="py-2 px-2 text-center">Res</th>
                          <th className="py-2 px-3 text-left">Score / Method</th>
                          <th className="py-2 px-2 text-center">+1</th>
                          <th className="py-2 px-2 text-center">+2</th>
                          <th className="py-2 px-2 text-center">+4</th>
                          <th className="py-2 px-2 text-center">+5</th>
                          <th className="py-2 px-2 text-center">Team</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedDualPreview.bouts.map((b, idx) => (
                          <tr
                            key={idx}
                            className={
                              b.isExhibition
                                ? 'bg-amber-50/60 hover:bg-amber-50'
                                : 'hover:bg-slate-50'
                            }
                          >
                            <td className="py-2 px-2 text-center font-extrabold text-purple-900 whitespace-nowrap">
                              {b.isExhibition ? `*${b.weight}` : b.weight}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-900">
                              <span>{b.wrestlerName}</span>
                              {b.isExhibition && (
                                <span className="ml-1.5 text-[10px] font-bold bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded">
                                  EXH
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-slate-700">{b.opponentName}</td>
                            <td className="py-2 px-2 text-center">
                              <span
                                className={`font-extrabold ${
                                  b.result === 'W' ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {b.result}
                              </span>
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">
                              {b.scoreDetail}
                            </td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts1}</td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts2}</td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts4}</td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts5}</td>
                            <td className="py-2 px-2 text-center font-bold text-slate-700 whitespace-nowrap">
                              {b.isExhibition ? '0-0' : `${b.teamPtsFor}-${b.teamPtsAgainst}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : savedEventBouts.length > 0 ? (
                <div className="space-y-3">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                    Saved Dual Bouts for {activeDual?.name} ({savedEventBouts.length})
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 uppercase text-slate-500">
                          <th className="py-2 px-2 text-center">Wt</th>
                          <th className="py-2 px-3 text-left">Gettysburg</th>
                          <th className="py-2 px-3 text-left">Opponent</th>
                          <th className="py-2 px-2 text-center">Res</th>
                          <th className="py-2 px-3 text-left">Result</th>
                          <th className="py-2 px-2 text-center">+1</th>
                          <th className="py-2 px-2 text-center">+2</th>
                          <th className="py-2 px-2 text-center">+4</th>
                          <th className="py-2 px-2 text-center">+5</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {savedEventBouts
                          .slice()
                          .sort((a, b) => (a.boutOrder || 0) - (b.boutOrder || 0))
                          .map((b) => (
                            <tr key={b.id} className="hover:bg-slate-50">
                              <td className="py-2 px-2 text-center font-extrabold text-purple-900">
                                {b.isExhibition ? `*${b.weight}` : b.weight}
                              </td>
                              <td className="py-2 px-3 font-bold text-slate-900">
                                {b.wrestlerName}
                              </td>
                              <td className="py-2 px-3 text-slate-700">{b.opponentName}</td>
                              <td className="py-2 px-2 text-center font-extrabold">{b.result}</td>
                              <td className="py-2 px-3 font-semibold">{b.scoreDetail}</td>
                              <td className="py-2 px-2 text-center">{b.pts1 || 0}</td>
                              <td className="py-2 px-2 text-center">{b.pts2 || 0}</td>
                              <td className="py-2 px-2 text-center">{b.pts4 || 0}</td>
                              <td className="py-2 px-2 text-center">{b.pts5 || 0}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center text-xs text-slate-500">
                  Select a Dual Meet on the left and copy-paste the TrackWrestling Print Score Sheet
                  table (including any <code>*</code> exhibition matches) to preview and import.
                </div>
              )}
            </div>
          </div>
        )
      ) : tournaments.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-purple-950 font-bold text-sm">
            {renderLucideIcon(AlertTriangle, 'h-4 w-4 text-amber-600')}
            No Tournaments Found on {selectedSeason} Schedule
          </div>
          <p className="text-xs text-slate-600">
            Add at least one tournament event on your {selectedSeason} schedule first so FloWrestling
            CSV bouts bind to a scheduled tournament and canonical event series.
          </p>
          <button
            type="button"
            onClick={onGoToSchedule}
            className="inline-flex items-center gap-1.5 bg-purple-900 hover:bg-purple-800 text-white text-xs font-bold px-4 py-2 rounded-md cursor-pointer"
          >
            Open Schedule Manager
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                1. Import Tournament Bouts
              </h2>

              <div>
                <label htmlFor="ingest-tourney-select" className="block text-xs font-bold text-slate-700 mb-1">
                  Target Tournament ({selectedSeason})
                </label>
                <select
                  id="ingest-tourney-select"
                  name="ingestTourneySelect"
                  value={activeComp?.id || ''}
                  onChange={(e) => setSelectedCompId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900"
                >
                  {tournaments.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.date ? `${t.date} — ` : ''}
                      {t.name} {t.floCsvImported ? `(${t.boutCount || 0} bouts)` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="ingest-tourney-finish" className="block text-xs font-bold text-slate-700 mb-1">
                    Team Finish (Optional)
                  </label>
                  <input
                    id="ingest-tourney-finish"
                    name="ingestTourneyFinish"
                    type="text"
                    value={tourneyFinish}
                    onChange={(e) => setTourneyFinish(e.target.value)}
                    placeholder="e.g., 5th / 16"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="ingest-tourney-pts" className="block text-xs font-bold text-slate-700 mb-1">
                    Team Pts (Optional)
                  </label>
                  <input
                    id="ingest-tourney-pts"
                    name="ingestTourneyPts"
                    type="number"
                    step="0.5"
                    value={tourneyTeamPts}
                    onChange={(e) => setTourneyTeamPts(e.target.value)}
                    placeholder="e.g., 88.5"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ingest-csv-file" className="block text-xs font-bold text-slate-700 mb-1">
                  Upload FloWrestling CSV File
                </label>
                <input
                  id="ingest-csv-file"
                  name="ingestCsvFile"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileUpload}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-bold file:bg-purple-900 file:text-white hover:file:bg-purple-800 cursor-pointer"
                />
                {csvFileName && (
                  <div className="text-[11px] text-emerald-700 font-semibold mt-1">
                    Loaded: {csvFileName}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="ingest-target-school" className="block text-xs font-bold text-slate-700 mb-1">
                  Team School Filter in CSV
                </label>
                {parsedPreview?.schools?.length > 0 ? (
                  <select
                    id="ingest-target-school"
                    name="ingestTargetSchool"
                    value={targetSchool}
                    onChange={(e) => setTargetSchool(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs font-bold"
                  >
                    {!parsedPreview.schools.some(
                      (s) => s.toLowerCase() === targetSchool.toLowerCase()
                    ) && <option value={targetSchool}>{targetSchool}</option>}
                    {parsedPreview.schools.map((sch) => (
                      <option key={sch} value={sch}>
                        {sch}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="ingest-target-school"
                    name="ingestTargetSchool"
                    type="text"
                    value={targetSchool}
                    onChange={(e) => setTargetSchool(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                  />
                )}
              </div>

              <div>
                <label htmlFor="ingest-csv-raw" className="block text-xs font-bold text-slate-700 mb-1">
                  Paste Flo CSV or TrackWrestling Team Results
                </label>
                <textarea
                  id="ingest-csv-raw"
                  name="ingestCsvRaw"
                  rows={5}
                  value={csvRawText}
                  onChange={(e) => setCsvRawText(e.target.value)}
                  placeholder={
                    'Paste FloWrestling CSV OR TrackWrestling Team Results:\nTeam:\nGettysburg\nWeight\nSummary\n103\nChamp. Round 1 - Wrestler A (Gettysburg) over Wrestler B (Opponent) (Dec 9-4)'
                  }
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-[11px] font-mono whitespace-pre overflow-x-auto"
                />
              </div>

              {(parseError || parsedPreview?.error) && (
                <div className="bg-rose-50 border border-rose-300 text-rose-900 rounded-md p-2.5 text-xs">
                  {parseError || parsedPreview.error}
                </div>
              )}

              <button
                type="button"
                disabled={
                  saving || !parsedPreview || Boolean(parsedPreview.error) || !parsedPreview.bouts.length
                }
                onClick={handleCommitFloCsv}
                className="w-full bg-purple-900 hover:bg-purple-800 disabled:opacity-40 text-white font-bold text-xs py-2.5 rounded-md transition cursor-pointer"
              >
                {saving
                  ? 'Saving Tournament Bouts...'
                  : `Save ${parsedPreview?.bouts?.length || 0} ${targetSchool} Bouts`}
              </button>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                  2. Enrich with Track Score Sheet
                </h2>
                <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded">
                  +1 / +2 / +4 / +5
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Paste the TrackWrestling Print Score Sheet for{' '}
                <strong>{activeComp?.name || 'this tournament'}</strong> to attach +1, +2, +4, and
                +5 scoring moves onto your saved tournament bouts ({savedEventBouts.length} saved).
              </p>

              <label htmlFor="ingest-track-tourney-raw" className="sr-only">
                Paste TrackWrestling Tournament Print Score Sheet
              </label>
              <textarea
                id="ingest-track-tourney-raw"
                name="ingestTrackTourneyRaw"
                rows={5}
                value={trackTourneyRawText}
                onChange={(e) => {
                  setTrackTourneyRawText(e.target.value);
                  setManualPairOverrides({});
                }}
                disabled={!savedEventBouts.length}
                placeholder={
                  savedEventBouts.length
                    ? 'Paste TrackWrestling Tournament Print Score Sheet (Weight, Wrestlers, Period 1, Period 2, Result)...'
                    : 'Save Step 1 tournament bouts first to enable Track Score Sheet merging.'
                }
                className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-[11px] font-mono whitespace-pre overflow-x-auto disabled:bg-slate-100"
              />

              {parsedTrackTourneyPreview?.error && (
                <div className="bg-rose-50 border border-rose-300 text-rose-900 rounded-md p-2.5 text-xs">
                  {parsedTrackTourneyPreview.error}
                </div>
              )}

              {parsedTrackTourneyPreview && !parsedTrackTourneyPreview.error && (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs space-y-2.5">
                  <div>
                    <div className="font-bold text-slate-800">
                      Found {parsedTrackTourneyPreview.gettysburgEntries.length} Gettysburg bouts in
                      print sheet:
                    </div>
                    <div className="text-emerald-700 font-semibold">
                      &bull; {parsedTrackTourneyPreview.matchedCount} matched to saved bouts
                    </div>
                    {parsedTrackTourneyPreview.unmatchedCount > 0 && (
                      <div className="text-amber-700 font-semibold">
                        &bull; {parsedTrackTourneyPreview.unmatchedCount} unmatched (assign below or
                        skip)
                      </div>
                    )}
                  </div>

                  {parsedTrackTourneyPreview.gettysburgEntries.some((e) => !e.matchedBout) && (
                    <div className="border-t border-slate-200 pt-2 space-y-2 max-h-64 overflow-y-auto">
                      <div className="text-[11px] font-bold uppercase text-slate-600">
                        Unmatched Print-Sheet Bouts (Manual Linker)
                      </div>
                      {parsedTrackTourneyPreview.gettysburgEntries
                        .filter((e) => !e.matchedBout)
                        .map((entry) => {
                          const sameWeightCandidates = savedEventBouts.filter(
                            (b) =>
                              String(b.weight) === String(entry.weight) &&
                              b.method !== 'BYE'
                          );
                          return (
                            <div
                              key={entry.entryIndex}
                              className="bg-white border border-amber-200 rounded p-2 space-y-1"
                            >
                              <div className="text-[11px] font-bold text-slate-900">
                                {entry.weight} lbs: {entry.wrestlerName} vs. {entry.opponentName}{' '}
                                <span className="text-slate-500 font-normal">
                                  ({entry.scoreDetail} &bull; +1:{entry.pts1} +2:{entry.pts2} +4:
                                  {entry.pts4} +5:{entry.pts5})
                                </span>
                              </div>
                              <label htmlFor={`unmatched-pair-${entry.entryIndex}`} className="sr-only">
                                Link unmatched bout for {entry.wrestlerName}
                              </label>
                              <select
                                id={`unmatched-pair-${entry.entryIndex}`}
                                name={`unmatchedPair_${entry.entryIndex}`}
                                value={manualPairOverrides[entry.entryIndex] || ''}
                                onChange={(e) =>
                                  setManualPairOverrides((prev) => ({
                                    ...prev,
                                    [entry.entryIndex]: e.target.value
                                  }))
                                }
                                className="w-full rounded border border-slate-300 px-2 py-1 text-[11px] bg-slate-50"
                              >
                                <option value="">-- Select Saved Bout to Link --</option>
                                <option value="__skip__">Skip / Ignore this bout</option>
                                {sameWeightCandidates.map((cand) => (
                                  <option key={cand.id} value={cand.id}>
                                    {cand.wrestlerName} vs. {cand.opponentName} ({cand.round} &bull;{' '}
                                    {cand.result} {cand.scoreDetail})
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={
                  enrichingTrack ||
                  !savedEventBouts.length ||
                  !parsedTrackTourneyPreview ||
                  Boolean(parsedTrackTourneyPreview.error) ||
                  !parsedTrackTourneyPreview.matchedCount
                }
                onClick={handleCommitTrackTourneyEnrich}
                className="w-full bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white font-bold text-xs py-2.5 rounded-md transition cursor-pointer"
              >
                {enrichingTrack
                  ? 'Merging Scoring Telemetry...'
                  : `Merge +1/+2/+4/+5 onto ${
                      parsedTrackTourneyPreview?.matchedCount || 0
                    } Saved Bouts`}
              </button>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-bold uppercase tracking-wider text-purple-900">
                    {parsedPreview && !parsedPreview.error
                      ? `Parsed Tournament Box Preview — ${targetSchool} (${parsedPreview.wrestlerBoxes.length} Wrestlers, ${parsedPreview.bouts.length} Bouts)`
                      : activeComp
                      ? `Saved Bouts for ${activeComp.name} (${savedEventBouts.length})`
                      : 'Tournament Box Preview'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {parsedPreview && !parsedPreview.error
                      ? `Scanned ${parsedPreview.totalCsvRows} total tournament bouts across ${parsedPreview.schools.length} teams.`
                      : 'Upload or paste a FloWrestling CSV export or TrackWrestling summary on the left to preview and import bouts.'}
                  </p>
                </div>
              </div>

              {parsedPreview && !parsedPreview.error && parsedPreview.wrestlerBoxes.length > 0 ? (
                <div className="space-y-4">
                  {parsedPreview.wrestlerBoxes.map((box) => (
                    <div
                      key={`${box.weight}_${box.athleteId}`}
                      className="border border-slate-200 rounded-lg overflow-hidden"
                    >
                      <div className="bg-slate-100 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
                        <div className="flex items-center gap-2">
                          <span className="bg-purple-900 text-white text-xs font-extrabold px-2 py-0.5 rounded">
                            {box.weight}
                          </span>
                          <span className="font-extrabold text-sm text-slate-900">
                            {box.wrestlerName}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              box.identityStatus === 'exact'
                                ? 'bg-emerald-100 text-emerald-900'
                                : box.identityStatus === 'fuzzy'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {box.identityStatus === 'exact'
                              ? 'Roster Linked'
                              : box.identityStatus === 'fuzzy'
                              ? 'Fuzzy Roster Match'
                              : 'Unlinked / New'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-bold text-slate-700">
                            Record: {box.wins}-{box.losses}
                          </span>
                          {box.placeFinish && (
                            <span
                              className={`font-extrabold px-2.5 py-0.5 rounded ${getPlaceBadgeClass(
                                box.placeFinish
                              )}`}
                            >
                              {box.placeFinish} Place
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500 uppercase bg-white">
                              <th className="py-1.5 px-3 text-left">Round</th>
                              <th className="py-1.5 px-3 text-left">Opponent</th>
                              <th className="py-1.5 px-2 text-center">Res</th>
                              <th className="py-1.5 px-3 text-left">Score / Method</th>
                              <th className="py-1.5 px-2 text-center">Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {box.bouts.map((b, i) => (
                              <tr key={i} className="hover:bg-slate-50">
                                <td className="py-1.5 px-3 font-medium text-slate-700">
                                  {b.round || '—'}
                                </td>
                                <td className="py-1.5 px-3 text-slate-900">
                                  <strong>{b.opponentName}</strong>
                                  {b.opponentSchool && (
                                    <span className="text-slate-500"> ({b.opponentSchool})</span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-center">
                                  <span
                                    className={`font-extrabold ${
                                      b.result === 'W'
                                        ? 'text-emerald-700'
                                        : b.result === 'L'
                                        ? 'text-rose-700'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {b.result}
                                  </span>
                                </td>
                                <td className="py-1.5 px-3 font-semibold text-slate-800">
                                  {b.scoreDetail}
                                </td>
                                <td className="py-1.5 px-2 text-center text-slate-500">
                                  {formatDuration(b.durationSec) || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              ) : savedEventBouts.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 uppercase text-slate-500">
                        <th className="py-2 px-2 text-center">Wt</th>
                        <th className="py-2 px-3 text-left">Wrestler</th>
                        <th className="py-2 px-3 text-left">Round</th>
                        <th className="py-2 px-3 text-left">Opponent</th>
                        <th className="py-2 px-2 text-center">Res</th>
                        <th className="py-2 px-3 text-left">Result Detail</th>
                        <th className="py-2 px-2 text-center">+1</th>
                        <th className="py-2 px-2 text-center">+2</th>
                        <th className="py-2 px-2 text-center">+4</th>
                        <th className="py-2 px-2 text-center">+5</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {savedEventBouts
                        .slice()
                        .sort(
                          (a, b) =>
                            Number(a.weight) - Number(b.weight) ||
                            a.wrestlerName.localeCompare(b.wrestlerName) ||
                            (a.roundOrder || 0) - (b.roundOrder || 0)
                        )
                        .map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50">
                            <td className="py-2 px-2 text-center font-bold text-purple-900">
                              {b.weight}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-900">{b.wrestlerName}</td>
                            <td className="py-2 px-3 text-slate-600">{b.round}</td>
                            <td className="py-2 px-3 text-slate-800">
                              {b.opponentName}{' '}
                              {b.opponentSchool ? `(${b.opponentSchool})` : ''}
                            </td>
                            <td className="py-2 px-2 text-center font-extrabold">{b.result}</td>
                            <td className="py-2 px-3 font-semibold">{b.scoreDetail}</td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts1 || 0}</td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts2 || 0}</td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts4 || 0}</td>
                            <td className="py-2 px-2 text-center text-slate-700">{b.pts5 || 0}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center text-xs text-slate-500">
                  Select a tournament on the left and upload or paste its FloWrestling CSV file or
                  TrackWrestling summary to preview and import bouts.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 8. PILLAR 5: RECORD BOOK & BOUT HISTORY
// ============================================================================
function buildRecordLeaderboardSidearmHtml(title, subtitle, columns, rows) {
  const thHtml = columns
    .map(
      (c) =>
        `<th style="padding:7px 10px;text-align:${c.align || 'left'};">${escapeHtml(
          c.label
        )}</th>`
    )
    .join('');

  const trHtml = rows
    .map((r, idx) => {
      const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      const tds = columns
        .map(
          (c) =>
            `<td style="padding:6px 10px;text-align:${
              c.align || 'left'
            };font-weight:${c.bold ? '800' : '500'};color:${
              c.accent ? '#3b0764' : '#0f172a'
            };">${escapeHtml(r[c.key] ?? '—')}</td>`
        )
        .join('');
      return `<tr style="background:${bg};border-bottom:1px solid #e2e8f0;">${tds}</tr>`;
    })
    .join('\n');

  return `<div style="font-family:Arial,sans-serif;max-width:900px;">
  <div style="background:#3b0764;color:#ffffff;padding:10px 14px;font-size:15px;font-weight:800;">${escapeHtml(
    title
  )}</div>
  <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-top:none;padding:7px 14px;font-size:12px;color:#334155;margin-bottom:8px;">${escapeHtml(
    subtitle
  )}</div>
  <table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #cbd5e1;">
    <thead>
      <tr style="background:#1e293b;color:#f8fafc;font-size:11px;text-transform:uppercase;">${thHtml}</tr>
    </thead>
    <tbody>
${trHtml}
    </tbody>
  </table>
</div>`;
}

function RecordBookSection({
  seasons,
  allRoster,
  allCompetitions,
  allBouts,
  onNotify,
  initialJumpRequest,
  onClearJumpRequest
}) {
  const [recordTab, setRecordTab] = useState('career');
  const [category, setCategory] = useState('wins');
  const [weightFilter, setWeightFilter] = useState('ALL');
  const [eventTypeFilter, setEventTypeFilter] = useState('ALL');
  const [eraFilter, setEraFilter] = useState('ALL');
  const [minBouts, setMinBouts] = useState(5);
  const [selectedAthleteId, setSelectedAthleteId] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [showHtmlModal, setShowHtmlModal] = useState(false);

  useEffect(() => {
    if (initialJumpRequest?.athleteId) {
      setRecordTab('history');
      setSelectedAthleteId(initialJumpRequest.athleteId);
      setHistorySearch('');
      onClearJumpRequest?.();
    }
  }, [initialJumpRequest, onClearJumpRequest]);

  const seasonTdMap = useMemo(() => {
    const m = new Map();
    for (const s of seasons) {
      m.set(s.seasonId, Number(s.tdPoints) === 3 ? '3pt' : '2pt');
    }
    return m;
  }, [seasons]);

  const rosterLookup = useMemo(() => {
    const m = new Map();
    for (const r of allRoster) {
      m.set(r.id, r);
    }
    return m;
  }, [allRoster]);

  const compLookup = useMemo(() => {
    const m = new Map();
    for (const c of allCompetitions) {
      m.set(c.id, c);
    }
    return m;
  }, [allCompetitions]);

  const filteredBouts = useMemo(() => {
    return allBouts.filter((b) => {
      if (String(b.method || '').toUpperCase() === 'BYE' || b.result === 'BYE') return false;
      if (weightFilter !== 'ALL' && String(b.weight) !== String(weightFilter)) return false;
      if (eventTypeFilter === 'dual' && b.eventType !== 'dual') return false;
      if (eventTypeFilter === 'tournament' && b.eventType !== 'tournament') return false;
      if (eventTypeFilter === 'conference') {
        const comp = compLookup.get(b.competitionId);
        if (!comp?.isConference) return false;
      }
      if (eventTypeFilter === 'postseason') {
        const comp = compLookup.get(b.competitionId);
        if (!comp?.isPostseason) return false;
      }
      if (eraFilter !== 'ALL') {
        const era = seasonTdMap.get(b.seasonId) || '2pt';
        if (era !== eraFilter) return false;
      }
      return true;
    });
  }, [allBouts, compLookup, weightFilter, eventTypeFilter, eraFilter, seasonTdMap]);

  const leaderboard = useMemo(() => {
    const groups = new Map();

    for (const b of filteredBouts) {
      const rawNameClean = String(b.wrestlerName || '').trim().toLowerCase();
      if (
        rawNameClean === 'forfeit' ||
        rawNameClean === 'unknown' ||
        b.athleteId === 'wrestler_forfeit'
      ) {
        continue;
      }

      const athId = b.athleteId || slugifyId('wrestler', b.wrestlerName);
      const key = recordTab === 'season' ? `${athId}__${b.seasonId}` : athId;
      if (!groups.has(key)) {
        const prof = rosterLookup.get(athId);
        groups.set(key, {
          key,
          athleteId: athId,
          name: prof?.name || b.wrestlerName || 'Unknown',
          seasonId: b.seasonId || '',
          seasonsSet: new Set(b.seasonId ? [b.seasonId] : []),
          weightsSet: new Set(),
          bouts: [],
          wins: 0,
          losses: 0,
          falls: 0,
          tf: 0,
          pts1: 0,
          pts2: 0,
          pts4: 0,
          pts5: 0
        });
      }
      const g = groups.get(key);
      if (b.seasonId) g.seasonsSet.add(b.seasonId);
      if (b.weight) g.weightsSet.add(String(b.weight));
      g.bouts.push(b);

      const m = String(b.method || '').toUpperCase();
      if (b.result === 'W') {
        g.wins++;
        if (m === 'FALL' || m === 'F' || m === 'PIN' || m === 'VFA') g.falls++;
        else if (m === 'TF' || m === 'VSU' || m === 'VSU1') g.tf++;
      } else if (b.result === 'L') {
        g.losses++;
      }
      g.pts1 += Number(b.pts1 || 0);
      g.pts2 += Number(b.pts2 || 0);
      g.pts4 += Number(b.pts4 || 0);
      g.pts5 += Number(b.pts5 || 0);
    }

    const entries = Array.from(groups.values()).map((g) => {
      g.bouts.sort(compareBoutsChronological);
      let maxStreak = 0;
      let curStreak = 0;
      let streakSpan = '';
      let curStart = '';

      for (const b of g.bouts) {
        if (b.result === 'W') {
          if (curStreak === 0) curStart = formatDisplayDateMDY(b.date);
          curStreak++;
          if (curStreak > maxStreak) {
            maxStreak = curStreak;
            const endStr = formatDisplayDateMDY(b.date);
            streakSpan = curStart && endStr ? `${curStart} – ${endStr}` : '';
          }
        } else if (b.result === 'L') {
          curStreak = 0;
        }
      }

      const total = g.wins + g.losses;
      const winPctNum = total > 0 ? (g.wins / total) * 100 : 0;
      const bonus = g.falls + g.tf;
      const pts2Plus = g.pts2 + g.pts4 + g.pts5;
      const weightsLabel = Array.from(g.weightsSet)
        .sort((a, b) => Number(a) - Number(b))
        .join('/');

      return {
        ...g,
        total,
        winPctNum,
        winPctStr: `${winPctNum.toFixed(1)}%`,
        bonus,
        pts2Plus,
        maxStreak,
        streakSpan,
        weightsLabel: weightsLabel || '—',
        recordStr: `${g.wins}-${g.losses}`,
        spanLabel:
          recordTab === 'season'
            ? g.seasonId
            : Array.from(g.seasonsSet).sort().join(', ') || '—'
      };
    });

    if (category === 'fastestPin') {
      const pins = filteredBouts
        .filter((b) => {
          const m = String(b.method || '').toUpperCase();
          return (
            b.result === 'W' &&
            (m === 'FALL' || m === 'F' || m === 'PIN' || m === 'VFA') &&
            b.durationSec != null &&
            Number(b.durationSec) > 0
          );
        })
        .map((b) => {
          const prof = rosterLookup.get(b.athleteId);
          return {
            key: b.id,
            name: prof?.name || b.wrestlerName,
            weight: b.weight,
            timeSec: Number(b.durationSec),
            timeStr: formatDuration(b.durationSec),
            opponent: b.opponentSchool
              ? `${b.opponentName} (${b.opponentSchool})`
              : b.opponentName,
            event: b.competitionName,
            dateStr: formatDisplayDateMDY(b.date) || '—',
            seasonId: b.seasonId
          };
        })
        .sort((a, b) => a.timeSec - b.timeSec);

      return pins.slice(0, 50).map((p, idx) => ({ ...p, rank: idx + 1 }));
    }

    const qualified =
      category === 'winPct'
        ? entries.filter((e) => e.total >= Number(minBouts || 1))
        : entries.filter((e) => e.total > 0);

    qualified.sort((a, b) => {
      if (category === 'wins') return b.wins - a.wins || a.losses - b.losses;
      if (category === 'winPct') return b.winPctNum - a.winPctNum || b.wins - a.wins;
      if (category === 'falls') return b.falls - a.falls || b.wins - a.wins;
      if (category === 'bonus') return b.bonus - a.bonus || b.wins - a.wins;
      if (category === 'tf') return b.tf - a.tf || b.wins - a.wins;
      if (category === 'pts2Plus') return b.pts2Plus - a.pts2Plus || b.wins - a.wins;
      if (category === 'pts4Plus') return b.pts4 + b.pts5 - (a.pts4 + a.pts5) || b.wins - a.wins;
      if (category === 'streak') return b.maxStreak - a.maxStreak || b.wins - a.wins;
      return b.wins - a.wins;
    });

    return qualified
      .slice(0, 50)
      .map((item, idx) => ({ ...item, pts4Plus: item.pts4 + item.pts5, rank: idx + 1 }));
  }, [filteredBouts, recordTab, category, minBouts, rosterLookup]);

  const athletesWithBouts = useMemo(() => {
    const map = new Map();
    for (const b of allBouts) {
      if (String(b.method || '').toUpperCase() === 'BYE' || b.result === 'BYE') continue;
      const rawNameClean = String(b.wrestlerName || '').trim().toLowerCase();
      if (
        rawNameClean === 'forfeit' ||
        rawNameClean === 'unknown' ||
        b.athleteId === 'wrestler_forfeit'
      ) {
        continue;
      }
      const id = b.athleteId || slugifyId('wrestler', b.wrestlerName);
      if (!map.has(id)) {
        const prof = rosterLookup.get(id);
        map.set(id, {
          id,
          name: prof?.name || b.wrestlerName || 'Unknown',
          classYear: prof?.classYear || '',
          weight: prof?.weight || b.weight || '',
          bouts: []
        });
      }
      map.get(id).bouts.push(b);
    }
    const q = historySearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((a) => !q || a.name.toLowerCase().includes(q) || String(a.weight).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allBouts, rosterLookup, historySearch]);

  const activeHistoryAthlete = useMemo(
    () =>
      athletesWithBouts.find((a) => a.id === selectedAthleteId) || athletesWithBouts[0] || null,
    [athletesWithBouts, selectedAthleteId]
  );

  const historySummary = useMemo(() => {
    if (!activeHistoryAthlete) return null;
    const sorted = activeHistoryAthlete.bouts
      .slice()
      .sort(compareBoutsChronological);
    let w = 0;
    let l = 0;
    let falls = 0;
    let tf = 0;
    let pts1 = 0;
    let pts2 = 0;
    let pts4 = 0;
    let pts5 = 0;
    for (const b of sorted) {
      const m = String(b.method || '').toUpperCase();
      if (b.result === 'W') {
        w++;
        if (m === 'FALL' || m === 'F' || m === 'PIN' || m === 'VFA') falls++;
        else if (m === 'TF' || m === 'VSU' || m === 'VSU1') tf++;
      } else if (b.result === 'L') {
        l++;
      }
      pts1 += Number(b.pts1 || 0);
      pts2 += Number(b.pts2 || 0);
      pts4 += Number(b.pts4 || 0);
      pts5 += Number(b.pts5 || 0);
    }
    return { sorted, w, l, falls, tf, pts1, pts2, pts4, pts5 };
  }, [activeHistoryAthlete]);

  const categoryLabels = {
    wins: 'Most Victories',
    winPct: 'Highest Winning Percentage',
    falls: 'Most Falls (Pins)',
    bonus: 'Most Bonus-Point Wins (Fall/TF)',
    tf: 'Most Technical Falls (VSU)',
    pts2Plus: 'Most 2+ Point Moves (+2/+4/+5)',
    pts4Plus: 'Most 4 & 5-Point Moves (+4/+5)',
    streak: 'Longest Consecutive Win Streak',
    fastestPin: 'Fastest Falls (Pins)'
  };

  const leaderboardHtml = useMemo(() => {
    const title = `Gettysburg Women's Wrestling Record Book — ${
      category === 'fastestPin'
        ? 'Fastest Pins'
        : `${recordTab === 'career' ? 'Career' : 'Single-Season'} ${categoryLabels[category]}`
    }`;
    const formatLabelMap = {
      ALL: 'All Formats',
      dual: 'Duals Only',
      tournament: 'Tournaments Only',
      conference: 'Conference Only',
      postseason: 'Postseason Only'
    };
    const sub = [
      weightFilter === 'ALL' ? 'All Weight Classes (103–207)' : `${weightFilter} lbs`,
      formatLabelMap[eventTypeFilter] || 'All Formats',
      eraFilter === '2pt'
        ? '2-Pt Takedown Era'
        : eraFilter === '3pt'
        ? '3-Pt Takedown Era'
        : 'All Eras'
    ].join(' • ');

    if (category === 'fastestPin') {
      return buildRecordLeaderboardSidearmHtml(
        title,
        sub,
        [
          { key: 'rank', label: 'Rk', align: 'center', bold: true },
          { key: 'timeStr', label: 'Time', align: 'center', bold: true, accent: true },
          { key: 'name', label: 'Wrestler', bold: true },
          { key: 'weight', label: 'Wt', align: 'center' },
          { key: 'opponent', label: 'Opponent' },
          { key: 'event', label: 'Event' },
          { key: 'dateStr', label: 'Date', align: 'center' }
        ],
        leaderboard
      );
    }

    const statColMap = {
      wins: { key: 'wins', label: 'Wins' },
      winPct: { key: 'winPctStr', label: 'Win %' },
      falls: { key: 'falls', label: 'Falls' },
      bonus: { key: 'bonus', label: 'Bonus' },
      tf: { key: 'tf', label: 'TF' },
      pts2Plus: { key: 'pts2Plus', label: '2+ Pt Moves' },
      pts4Plus: { key: 'pts4Plus', label: '4 & 5-Pt Moves' },
      streak: { key: 'maxStreak', label: 'Win Streak' }
    };
    const mainCol = statColMap[category] || statColMap.wins;

    return buildRecordLeaderboardSidearmHtml(
      title,
      sub,
      [
        { key: 'rank', label: 'Rk', align: 'center', bold: true },
        { key: 'name', label: 'Wrestler', bold: true },
        { key: 'weightsLabel', label: 'Wt', align: 'center' },
        { key: 'spanLabel', label: recordTab === 'season' ? 'Season' : 'Years', align: 'center' },
        { key: 'recordStr', label: 'Record', align: 'center' },
        { key: mainCol.key, label: mainCol.label, align: 'center', bold: true, accent: true }
      ],
      leaderboard
    );
  }, [category, recordTab, weightFilter, eventTypeFilter, eraFilter, leaderboard]);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'career', label: 'Career Leaders' },
              { id: 'season', label: 'Single-Season Leaders' },
              { id: 'history', label: 'Wrestler Career Bout History' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRecordTab(t.id)}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border transition cursor-pointer ${
                  recordTab === t.id
                    ? 'bg-purple-900 text-white border-purple-900'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {recordTab !== 'history' && (
            <button
              type="button"
              onClick={() => setShowHtmlModal(true)}
              className="bg-purple-900 hover:bg-purple-800 text-white text-xs font-bold px-3.5 py-2 rounded-md cursor-pointer"
            >
              Export Sidearm Leaderboard HTML
            </button>
          )}
        </div>

        {recordTab !== 'history' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
            <div>
              <label htmlFor="records-category" className="font-bold text-slate-500 mr-1.5">
                Category:
              </label>
              <select
                id="records-category"
                name="recordsCategory"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1 font-bold text-purple-950"
              >
                {Object.entries(categoryLabels).map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="records-weight" className="font-bold text-slate-500 mr-1.5">
                Weight:
              </label>
              <select
                id="records-weight"
                name="recordsWeight"
                value={weightFilter}
                onChange={(e) => setWeightFilter(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1 font-bold text-slate-800"
              >
                <option value="ALL">All Weights (103–207)</option>
                {WEIGHT_CLASSES.map((w) => (
                  <option key={w} value={w}>
                    {w} lbs
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="records-format" className="font-bold text-slate-500 mr-1.5">
                Format:
              </label>
              <select
                id="records-format"
                name="recordsFormat"
                value={eventTypeFilter}
                onChange={(e) => setEventTypeFilter(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1 font-bold text-slate-800"
              >
                <option value="ALL">Duals + Tournaments</option>
                <option value="dual">Duals Only</option>
                <option value="tournament">Tournaments Only</option>
                <option value="conference">Conference Only</option>
                <option value="postseason">Postseason Only</option>
              </select>
            </div>

            <div>
              <label htmlFor="records-era" className="font-bold text-slate-500 mr-1.5">
                Scoring Era:
              </label>
              <select
                id="records-era"
                name="recordsEra"
                value={eraFilter}
                onChange={(e) => setEraFilter(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1 font-bold text-slate-800"
              >
                <option value="ALL">All Eras</option>
                <option value="2pt">2-Pt Takedown Era</option>
                <option value="3pt">3-Pt Takedown Era</option>
              </select>
            </div>

            {category === 'winPct' && (
              <div className="flex items-center gap-1.5">
                <label htmlFor="records-min-bouts" className="font-bold text-slate-500">
                  Min Bouts:
                </label>
                <input
                  id="records-min-bouts"
                  name="recordsMinBouts"
                  type="number"
                  min={1}
                  max={200}
                  value={minBouts}
                  onChange={(e) => setMinBouts(Number(e.target.value) || 1)}
                  className="w-16 rounded border border-slate-300 px-2 py-1 font-bold"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {recordTab !== 'history' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="bg-purple-950 text-white px-4 py-3 flex items-center justify-between">
            <div className="font-extrabold text-sm">
              {category === 'fastestPin'
                ? 'Fastest Falls (Pins)'
                : `${recordTab === 'career' ? 'Career' : 'Single-Season'} — ${
                    categoryLabels[category]
                  }`}
            </div>
            <div className="text-xs text-fuchsia-200 font-semibold">
              {weightFilter === 'ALL' ? 'All Weights' : `${weightFilter} lbs`} &bull;{' '}
              {leaderboard.length} Ranked
            </div>
          </div>

          {category === 'fastestPin' ? (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-800 text-white uppercase text-[11px]">
                  <th className="py-2.5 px-3 text-center w-14">Rank</th>
                  <th className="py-2.5 px-3 text-center w-24">Time</th>
                  <th className="py-2.5 px-3 text-left">Wrestler</th>
                  <th className="py-2.5 px-2 text-center w-16">Wt</th>
                  <th className="py-2.5 px-3 text-left">Opponent</th>
                  <th className="py-2.5 px-3 text-left">Event</th>
                  <th className="py-2.5 px-3 text-center w-28">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {leaderboard.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No timed falls match the selected filters yet.
                    </td>
                  </tr>
                ) : (
                  leaderboard.map((p) => (
                    <tr key={p.key} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-center font-extrabold text-slate-700">
                        {p.rank}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-black text-purple-950">
                        {p.timeStr}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{p.name}</td>
                      <td className="py-2.5 px-2 text-center font-bold text-purple-900">
                        {p.weight}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800">{p.opponent}</td>
                      <td className="py-2.5 px-3 text-slate-600">{p.event}</td>
                      <td className="py-2.5 px-3 text-center text-slate-600">{p.dateStr}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-800 text-white uppercase text-[11px]">
                  <th className="py-2.5 px-3 text-center w-14">Rank</th>
                  <th className="py-2.5 px-3 text-left">Wrestler</th>
                  <th className="py-2.5 px-2 text-center w-24">Weight(s)</th>
                  <th className="py-2.5 px-3 text-center w-32">
                    {recordTab === 'season' ? 'Season' : 'Seasons'}
                  </th>
                  <th className="py-2.5 px-3 text-center w-24">Record</th>
                  <th className="py-2.5 px-3 text-center w-28">
                    {category === 'wins'
                      ? 'Wins'
                      : category === 'winPct'
                      ? 'Win %'
                      : category === 'falls'
                      ? 'Falls'
                      : category === 'bonus'
                      ? 'Bonus Wins'
                      : category === 'tf'
                      ? 'Tech Falls'
                      : category === 'pts2Plus'
                      ? '2+ Pt Moves'
                      : category === 'pts4Plus'
                      ? '4 & 5-Pt Moves'
                      : 'Win Streak'}
                  </th>
                  {category === 'streak' && (
                    <th className="py-2.5 px-3 text-left">Streak Date Span</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {leaderboard.length === 0 ? (
                  <tr>
                    <td
                      colSpan={category === 'streak' ? 7 : 6}
                      className="py-8 text-center text-slate-500"
                    >
                      No wrestler records match the selected filters yet.
                    </td>
                  </tr>
                ) : (
                  leaderboard.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-center font-extrabold text-slate-700">
                        {row.rank}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{row.name}</td>
                      <td className="py-2.5 px-2 text-center font-bold text-purple-900">
                        {row.weightsLabel}
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-600">{row.spanLabel}</td>
                      <td className="py-2.5 px-3 text-center font-semibold text-slate-800">
                        {row.recordStr}
                      </td>
                      <td className="py-2.5 px-3 text-center font-black text-purple-950 text-sm">
                        {category === 'wins'
                          ? row.wins
                          : category === 'winPct'
                          ? row.winPctStr
                          : category === 'falls'
                          ? row.falls
                          : category === 'bonus'
                          ? row.bonus
                          : category === 'tf'
                          ? row.tf
                          : category === 'pts2Plus'
                          ? row.pts2Plus
                          : category === 'pts4Plus'
                          ? row.pts4Plus
                          : row.maxStreak}
                      </td>
                      {category === 'streak' && (
                        <td className="py-2.5 px-3 text-slate-600">{row.streakSpan || '—'}</td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-purple-900">
              Select Wrestler ({athletesWithBouts.length})
            </h3>
            <label htmlFor="records-history-search" className="sr-only">
              Filter athlete or weight
            </label>
            <input
              id="records-history-search"
              name="recordsHistorySearch"
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Filter athlete or weight..."
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
            <div className="max-h-[480px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {athletesWithBouts.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No athletes with ingested bouts yet.
                </div>
              ) : (
                athletesWithBouts.map((a) => {
                  const selected = activeHistoryAthlete?.id === a.id;
                  const wins = a.bouts.filter((b) => b.result === 'W').length;
                  const losses = a.bouts.filter((b) => b.result === 'L').length;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setSelectedAthleteId(a.id)}
                      className={`w-full px-3 py-2.5 text-left text-xs flex items-center justify-between cursor-pointer ${
                        selected
                          ? 'bg-purple-950 text-white font-bold'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span>
                        {a.name}{' '}
                        {a.weight && (
                          <span className={selected ? 'text-amber-300' : 'text-slate-500'}>
                            ({a.weight})
                          </span>
                        )}
                      </span>
                      <span className="font-mono font-bold">
                        {wins}-{losses}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            {!activeHistoryAthlete || !historySummary ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Select a wrestler on the left to inspect their complete career bout history.
              </div>
            ) : (
              <>
                <div className="bg-purple-950 text-white p-4 border-b-2 border-amber-400 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold">{activeHistoryAthlete.name}</h3>
                    <p className="text-xs text-purple-200">
                      Career Record: <strong>{historySummary.w}-{historySummary.l}</strong> &bull;{' '}
                      {historySummary.falls} Falls &bull; {historySummary.tf} TF
                    </p>
                  </div>
                  <div className="text-xs font-bold bg-black/30 px-3 py-1.5 rounded-lg text-amber-300">
                    {historySummary.pts1} (+1) &bull; {historySummary.pts2} (+2) &bull;{' '}
                    {historySummary.pts4} (+4) &bull; {historySummary.pts5} (+5)
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-800 text-white uppercase text-[11px]">
                        <th className="py-2 px-2.5 text-left">Date</th>
                        <th className="py-2 px-2 text-center">Season</th>
                        <th className="py-2 px-2.5 text-left">Event</th>
                        <th className="py-2 px-2 text-center">Wt</th>
                        <th className="py-2 px-2.5 text-left">Round</th>
                        <th className="py-2 px-2.5 text-left">Opponent</th>
                        <th className="py-2 px-2 text-center">W/L</th>
                        <th className="py-2 px-2.5 text-left">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {historySummary.sorted.map((b, i) => (
                        <tr key={b.id || i} className="hover:bg-slate-50">
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                            {formatDisplayDateMDY(b.date) || '—'}
                          </td>
                          <td className="py-2 px-2 text-center text-slate-500">{b.seasonId}</td>
                          <td className="py-2 px-2.5 font-semibold text-slate-800">
                            {b.competitionName}
                          </td>
                          <td className="py-2 px-2 text-center font-bold text-purple-900">
                            {b.weight}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600">{b.round || '—'}</td>
                          <td className="py-2 px-2.5 text-slate-900">
                            <strong>{b.opponentName}</strong>
                            {b.opponentSchool && (
                              <span className="text-slate-500"> ({b.opponentSchool})</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-extrabold">
                            <span
                              className={
                                b.result === 'W' ? 'text-emerald-700' : 'text-rose-700'
                              }
                            >
                              {b.result}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 font-mono font-bold text-purple-950">
                            {b.scoreDetail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showHtmlModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-4xl w-full p-5 shadow-2xl space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-purple-950">
                Sidearm Sports Record Book HTML
              </h3>
              <button
                type="button"
                onClick={() => setShowHtmlModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {renderLucideIcon(X, 'h-4 w-4')}
              </button>
            </div>
            <div className="overflow-y-auto flex-1 border border-slate-200 rounded-lg p-4 bg-slate-50">
              <div dangerouslySetInnerHTML={{ __html: leaderboardHtml }} />
              <label htmlFor="records-html-raw" className="sr-only">
                Raw Record Book HTML
              </label>
              <textarea
                id="records-html-raw"
                name="recordsHtmlRaw"
                readOnly
                rows={4}
                value={leaderboardHtml}
                className="mt-3 w-full font-mono text-[11px] bg-white border border-slate-300 rounded p-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `gettysburg_wwrestling_records_${recordTab}_${category}.html`,
                    leaderboardHtml,
                    'text/html;charset=utf-8;'
                  )
                }
                className="px-3.5 py-2 rounded-md text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
              >
                Download .HTML
              </button>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(leaderboardHtml);
                  onNotify?.('Copied Sidearm Record Book HTML to clipboard.');
                }}
                className="px-4 py-2 rounded-md text-xs font-bold bg-purple-900 hover:bg-purple-800 text-white cursor-pointer"
              >
                Copy HTML to Clipboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
