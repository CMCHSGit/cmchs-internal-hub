/* Setup, as Mindray's Setup menu has it: units, parameter colours, the hospital and office names printed on every
   printout and saved page, and the order of the trend parameters; plus whether the monitor is a human or vet uMEC12. These are the person's preferences for this
   browser, not patient data, so they are kept in this browser (localStorage) on this computer; nothing about a
   patient is ever stored there. Plain functions, tested in tests/setup.test.mjs. */
import { createContext, useContext } from 'react'

const KEY = 'umec12_setup'

/** Unit choices, as Mindray's Unit Setup lists them (22-Dec-2026). Values are converted for display, never changed.
 * `later`: PDMR has the setting, but no uMEC12 export seen holds such a reading, so it changes nothing yet; Setup says so. */
export const UNIT_CHOICES = {
  height: { label: 'Height', choices: ['cm', 'inch'] },
  weight: { label: 'Weight', choices: ['kg', 'lb'] },
  nibp: { label: 'NIBP', choices: ['mmHg', 'kPa'] },
  temp: { label: 'Temperature', choices: ['°C', '°F'] },
  co2: { label: 'CO2', choices: ['mmHg', 'kPa', '%'] },
  ibp: { label: 'IBP', choices: ['mmHg', 'kPa', 'cmH2O'], later: true },
  agCo2: { label: 'AG CO2', choices: ['mmHg', 'kPa', '%'], later: true },
  agO2: { label: 'AG O2', choices: ['mmHg', 'kPa', '%'], later: true },
  svr: { label: 'CCO SVR', choices: ['Ds/cm5', 'kPa·s/L'], later: true },
}

/** Colours for each module, by the class the charts use (TrendView GROUP_CLASS). */
export const COLOUR_GROUPS = [['ecg', 'ECG'], ['st', 'ST'], ['resp', 'RESP'], ['spo2', 'SpO2 and PR'], ['nibp', 'NIBP'], ['temp', 'TEMP'], ['co2', 'CO2']]
/** The rest of Mindray's Color Setup: parameters no uMEC12 export seen has held (see `later` above). Default colours as its
 * screen shows them (22-Dec-2026), except IBP, GAS SEV and GAS DES, which were not on the part of the list seen. */
export const LATER_COLOURS = [['co', 'C.O.', '#ffffff'], ['ibp', 'IBP', '#ff0000'], ['gas', 'GAS', '#ffff00'], ['gas-n2o', 'GAS N2O', '#5b8ff9'], ['gas-co2', 'GAS CO2', '#ffff00'], ['gas-o2', 'GAS O2', '#00ff00'], ['gas-hal', 'GAS HAL', '#ff0000'], ['gas-iso', 'GAS ISO', '#ff80ff'], ['gas-enf', 'GAS ENF', '#ff9933'], ['gas-sev', 'GAS SEV', '#ffff00'], ['gas-des', 'GAS DES', '#5b8ff9']]

export const DEFAULT_SETUP = {
  units: { height: 'cm', weight: 'kg', nibp: 'mmHg', temp: '°C', co2: 'mmHg', ibp: 'kPa', agCo2: '%', agO2: 'kPa', svr: 'Ds/cm5' },
  atm: 760, // mmHg, for CO2 as a percentage (Mindray's "Atmospheric")
  colours: {}, // class → #rrggbb; missing = the page's own colour for the light or dark theme
  hospital: '',
  office: '',
  order: [], // trend parameter keys in the person's order; missing ones follow in module order
  monitor: 'human', // 'human' or 'vet': how to read the patient type (the export doesn't say; patient.js typeFromCode)
}

/** Which kind of uMEC12 the exports come from: the patient types each reads its numbers as. */
export const MONITOR_CHOICES = [['human', 'Human (ADU, PED, NEO)'], ['vet', 'Vet (Canine, Feline, Other)']]

/** A setup read back from storage, with anything unknown or out of range replaced by the default. */
export function cleanSetup(s) {
  const d = DEFAULT_SETUP, units = {}
  for (const [k, { choices }] of Object.entries(UNIT_CHOICES)) units[k] = choices.includes(s?.units?.[k]) ? s.units[k] : d.units[k]
  const colours = {}
  for (const [k] of [...COLOUR_GROUPS, ...LATER_COLOURS]) if (/^#[0-9a-f]{6}$/i.test(s?.colours?.[k] || '')) colours[k] = s.colours[k]
  const atm = Number(s?.atm)
  return {
    units, colours,
    atm: atm >= 400 && atm <= 900 ? Math.round(atm) : d.atm,
    hospital: typeof s?.hospital === 'string' ? s.hospital.slice(0, 120) : '',
    office: typeof s?.office === 'string' ? s.office.slice(0, 120) : '',
    order: Array.isArray(s?.order) ? s.order.filter(k => typeof k === 'string').slice(0, 200) : [],
    monitor: s?.monitor === 'vet' ? 'vet' : 'human',
  }
}

export function loadSetup() {
  try { return cleanSetup(JSON.parse(localStorage.getItem(KEY) || 'null')) } catch { return cleanSetup(null) }
}
export function storeSetup(s) {
  try { localStorage.setItem(KEY, JSON.stringify(cleanSetup(s))) } catch { /* private mode: it lasts this visit */ }
}

export const SetupContext = createContext({ setup: DEFAULT_SETUP, setSetup: () => {} })
export const useSetup = () => useContext(SetupContext)

/** How much of each unit makes 1 mmHg; % is of the atmospheric pressure. */
const PER_MMHG = { mmHg: () => 1, kPa: () => 0.133322, cmH2O: () => 1.35951, '%': (atm) => 100 / atm }
/** Setup's unit for each group of pressure readings. */
const PRESSURE = { NIBP: 'nibp', IBP: 'ibp', CO2: 'co2', 'AG CO2': 'agCo2', 'AG O2': 'agO2' }
const same = (unit, digits) => ({ unit, f: (v) => v, back: (v) => v, digits, changed: false })
const scaled = (unit, k, digits) => ({ unit, f: (v) => v * k, back: (v) => v / k, digits, changed: true })

/**
 * How to show a value the monitor recorded in `unit` for a parameter of `group`, in the units chosen in Setup:
 * `{ unit, f (recorded → shown), back (shown → recorded), digits, changed }`. Only the conversions Mindray's Setup
 * offers; anything else is shown as recorded.
 */
export function converter(unit, group, setup, digits = 0) {
  const u = { ...DEFAULT_SETUP.units, ...setup?.units }
  if (unit === '°C' && u.temp === '°F') return { unit: '°F', f: (v) => v * 9 / 5 + 32, back: (v) => (v - 32) * 5 / 9, digits: Math.max(1, digits), changed: true }
  if (unit === 'Ds/cm5' && u.svr === 'kPa·s/L') return scaled(u.svr, 0.1, Math.max(1, digits))
  const to = u[PRESSURE[group]]
  if (to && PER_MMHG[unit] && to !== unit) {
    const atm = setup?.atm || DEFAULT_SETUP.atm
    return scaled(to, PER_MMHG[to](atm) / PER_MMHG[unit](atm), to === 'kPa' || to === '%' ? 1 : digits)
  }
  return same(unit, digits)
}

/** Height and weight as the form shows them: stored metric (cm, kg), shown in the chosen unit. */
export function bodyUnit(kind, setup) {
  const u = setup?.units || DEFAULT_SETUP.units
  if (kind === 'height' && u.height === 'inch') return { unit: 'inch', f: (v) => v / 2.54, back: (v) => v * 2.54, digits: 1 }
  if (kind === 'weight' && u.weight === 'lb') return { unit: 'lb', f: (v) => v / 0.45359237, back: (v) => v * 0.45359237, digits: 1 }
  return { unit: kind === 'height' ? 'cm' : 'kg', f: (v) => v, back: (v) => v, digits: 1 }
}

/** Items in the person's order (keys in `order` first, as listed), then the rest as they came. */
export function inOrder(items, order) {
  if (!order?.length) return items
  const at = new Map(order.map((k, i) => [k, i]))
  return items.map((it, i) => [it, at.has(it.key) ? at.get(it.key) : order.length + i]).sort((a, b) => a[1] - b[1]).map(([it]) => it)
}
