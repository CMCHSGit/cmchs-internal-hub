/* What the monitor's numbers mean. The export identifies modules and parameters
   only by number; these names were matched against Mindray's own Patient Data
   Management and Review showing the same test patients (HR 60, PVCs 0, RR 20,
   SpO2 98, PR 60, T1 37.0, T2 37.2, Td 0.2, NIBP 120/93/80, CO2 38, INS 2,
   AwRR 20). `inferred` marks a name taken from the module's structure and
   Mindray's usual order, not seen on Mindray's screen yet. A parameter not
   listed here is shown by number only, never given a guessed name. */

export const GROUPS = ['ECG', 'ST', 'RESP', 'SpO2', 'PR', 'NIBP', 'TEMP', 'CO2']

const ST_LEADS = [[11751, 'I'], [11754, 'II'], [11757, 'III'], [11750, 'aVR'], [11749, 'aVL'], [11748, 'aVF'],
  [11770, 'V1'], [11771, 'V2'], [11772, 'V3'], [11773, 'V4'], [11774, 'V5'], [11775, 'V6']]

/** `type`: the module's number; `id`: the parameter's number inside it; `pos`: its place when the id repeats. */
export const PARAMS = [
  { key: 'HR', label: 'HR', unit: 'bpm', group: 'ECG', type: 11709, id: 11718, on: true },
  { key: 'PVCs', label: 'PVCs', unit: '/min', group: 'ECG', type: 11709, id: 11722, on: true },
  ...ST_LEADS.map(([id, lead]) => ({ key: 'ST-' + lead, label: 'ST ' + lead, unit: 'mV', group: 'ST', type: 11709, id, inferred: true })),
  { key: 'RR', label: 'RR', unit: 'rpm', group: 'RESP', type: 13122, id: 13123, on: true },
  { key: 'SpO2', label: 'SpO2', unit: '%', group: 'SpO2', type: 13300, id: 13303, on: true },
  { key: 'PR-SpO2', label: 'PR (from SpO2)', unit: 'bpm', group: 'SpO2', type: 13300, id: 13302 },
  { key: 'PI', label: 'PI', unit: '', group: 'SpO2', type: 13300, id: 14760, inferred: true },
  { key: 'PR', label: 'PR', unit: 'bpm', group: 'PR', type: 12819, id: 13302, on: true },
  // NIBP: the module repeats S, M, D; the second set (places 8-10) is the last measurement, with its time in places 4 and 5.
  { key: 'NIBP-S', label: 'NIBP S', unit: 'mmHg', group: 'NIBP', type: 12520, id: 12523, pos: 8, nibp: true, on: true },
  { key: 'NIBP-M', label: 'NIBP M', unit: 'mmHg', group: 'NIBP', type: 12520, id: 12522, pos: 9, nibp: true, on: true },
  { key: 'NIBP-D', label: 'NIBP D', unit: 'mmHg', group: 'NIBP', type: 12520, id: 12521, pos: 10, nibp: true, on: true },
  { key: 'T1', label: 'T1', unit: '°C', group: 'TEMP', type: 13422, id: 13423, on: true },
  { key: 'T2', label: 'T2', unit: '°C', group: 'TEMP', type: 13422, id: 13424, on: true },
  { key: 'TD', label: 'Td', unit: '°C', group: 'TEMP', type: 13422, id: 13426 },
  { key: 'CO2', label: 'CO2', unit: 'mmHg', group: 'CO2', type: 11219, id: 11222, on: true },
  { key: 'INS', label: 'INS', unit: 'mmHg', group: 'CO2', type: 11219, id: 11223, on: true },
  { key: 'AwRR', label: 'AwRR', unit: 'rpm', group: 'CO2', type: 11219, id: 11221, on: true },
]

export const NIBP_TIME = { type: 12520, lo: 4, hi: 5 }

/** The catalogue entry for a module's parameter (by place for NIBP, whose ids repeat). */
export function paramFor(type, id, pos) {
  return PARAMS.find(p => p.type === type && p.id === id && (p.pos === undefined || p.pos === pos)) || null
}

/** Decimal places for a scale: 10 → 1, 100 → 2, 1000 → 2. */
export const digitsFor = (scale) => scale >= 100 ? 2 : scale >= 10 ? 1 : 0

/** Generic ids the monitor uses for internal fields (counters, clock halves): never shown as a parameter. */
export const INTERNAL_ID = 12572
