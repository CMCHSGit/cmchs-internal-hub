// Builds the Test Bench template for the Mindray uMEC12 patient monitor (human).
// Run: node apps/testbench/tools/make-umec12-template.mjs [outDir]   (default apps/testbench/templates)
// The file goes into the SharePoint Templates folder (Service\Test Software\CHS Test Bench\Templates); the bench picks it up there.
//
// Source: the completed CHS Ansur record "KQ-83010416 - uMec 12 AS-NZS 3551 EST and PVT 04.11.2026.mtr", made with the CHS Ansur template
// "0000 - uMEC Series AS-NZS 3551 EST and PVT DD.MM.YYYY Template.mtt": visual; ESA612 sequence with one CF group "SPO2, ECG, TEMP, NIBP, IBP"
// on one lead; ECG 60 ±1 bpm, square wave within 5 %, lead off, paced; Resp 20 ±2 rpm; SpO2 95–100 % on a finger; NIBP within ±3 mmHg at
// 0, 50 and 200 mmHg and leakage not over 6 mmHg/min; Temp 37 ±0.1 °C; IBP 200 ±4 mmHg, ART and LV waves; sidestream CO2 leak and 6.0 ±0.3 %;
// network, battery, production test. Steps are laid out as the Mindray uMEC12 Vet template (SharePoint, 25/11/2026), which checked the same
// procedure against the uMEC service manual: NIBP leakage before accuracy, NIBP accuracy read through the ProSim 8 gauge, both Temp and IBP
// channels, recorder checks. Electrical limits as the other bench templates (AS/NZS 3551:2012+A2: earth leakage 5000/10000 µA, B11.6, where
// the Ansur file's AS limits say 500/1000; mains to applied parts insulation over 1 Mohm, B9.3, recorded only in Ansur).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const outDir = process.argv[2] || path.join(here, '..', 'templates')
const step = (id, type, title, instructions, params = {}) => ({ id, type, title, instructions, images: [], hold: 0, params })
const reading = (label, unit, lo = '', hi = '') => ({ label, unit, lo, hi })
const pf = (label) => ({ label, unit: '', lo: '', hi: '' })
const LEAD = 'Connect the monitor’s mains lead to the ESA612 equipment outlet'
const AP = 'the ECG leads, SpO2 sensor, temperature probe, NIBP cuff and IBP cables fitted (all on the RA post)'
const ins = (id, target, title, lo, note = '') => step(id, 'esa_ins', `Insulation: ${title}`, `${LEAD} and switch the monitor on. Don’t touch the monitor during the test.${note ? ' ' + note : ''}`, { target, volts: 'HIGH', lo })

const template = {
  name: 'Mindray uMEC12 Patient Monitor',
  desc: 'Mindray uMEC12 patient monitor (Class I), applied parts type CF (SpO2, ECG, Temp, NIBP, IBP) on RA. From the CHS Ansur template “uMEC Series AS-NZS 3551 EST and PVT” as used for a uMEC12 on 04.11.2026, laid out as the uMEC12 Vet template. Electrical limits from AS/NZS 3551:2012+A2 (earth leakage 5000/10000 µA, B11.6; mains to applied parts over 1 Mohm, B9.3). ECG (60 bpm), respiration (20 rpm), temperature and IBP are ProSim 8 steps; IBP is zeroed from the bench first, then 200 mmHg static, then ART (120/80) and LV (120/0) waves on both channels. NIBP accuracy is read through the ProSim 8 gauge at 0, 50 and 200 mmHg. SpO2 (healthy finger), NIBP leakage, CO2, recorder, network and battery are checked by hand. Mark a second Temp or IBP channel, CO2 or the recorder N/A if not fitted.',
  category: 'Monitoring',
  highlight: true,
  manufacturer: 'Mindray',
  dut: ['Serial number', 'Manufacturer', 'Model', 'Customer', 'Location', 'CHS asset #', 'Customer asset #', 'Testing company', 'Testing engineer'],
  esaAuto: true, esaHalt: true,
  appliedParts: [{ id: 'ap1', name: 'SpO2, ECG, Temp, NIBP, IBP', apclass: 'CF', leads: ['RA'] }],
  steps: [
    step('visual', 'check', 'Visual inspection and power-on', 'Inspect the monitor, cables and accessories. Power-on test: insert the battery, connect the AC mains and press the power switch.', { items: [
      'The case, display screen, buttons, knob, power cord, mounting and accessories have no obvious signs of damage.',
      'The external connecting cables are not frayed and the connector pins are not loose or bent.',
      'The external connectors are not loose and their pins are not bent.',
      'The safety labels and data plate are clearly legible.',
      'Power-on test: the power indicator and alarm system work correctly and the monitor starts up properly.'] }),
    step('mains', 'esa_mains', 'Mains voltage', 'Plug the ESA612 into the mains supply you are testing from.'),
    step('pe', 'esa_pe', 'Protective earth resistance', `${LEAD}. Clip the red test lead to an exposed earthed metal part, such as a rear-panel screw or the equipotential terminal.`, { hi: 0.2 }),
    ins('ins-mins', 'MINS', 'mains to protective earth', 1),
    ins('ins-apins', 'APINS', 'applied parts to protective earth', '', 'Recorded only.'),
    ins('ins-mains-ap', 'MAINS_AP', 'mains to applied parts', 1, 'Must be over 1 Mohm (AS/NZS 3551 B9.3).'),
    ins('ins-mains-ne', 'MAINS_NE', 'mains to non-earth accessible conductive part', 1),
    ins('ins-ap-ne', 'AP_NE', 'applied parts to non-earth accessible conductive part', '', 'Recorded only.'),
    step('encl', 'esa_encl', 'Enclosure leakage', 'Connect the red test lead to a conductive non-earthed exposed part of the monitor.\nNote: only a representative sample of conductive non-earthed exposed parts needs to be tested.', { conds: [{ c: 'NC', hi: 100 }, { c: 'ON', hi: 500 }, { c: 'OE', hi: 500 }] }),
    step('earthl', 'esa_earthl', 'Earth leakage', `${LEAD}. The monitor will be switched on and off between conditions. Limits: 5000 µA normal, 10000 µA neutral open (AS/NZS 3551:2012+A2 B11.6).`, { conds: [{ c: 'NC', hi: 5000 }, { c: 'ON', hi: 10000 }] }),
    step('pat', 'esa_pat', 'Patient leakage', `Connect ${AP}. ${LEAD}.`, { mode: 'together', conds: [{ c: 'NC' }, { c: 'ON' }, { c: 'OE' }] }),
    step('map', 'esa_map', 'Mains on applied parts', `Connect ${AP}. ${LEAD}.`, { mode: 'together', pols: ['NORM'] }),
    step('ecg', 'ps_nsr', 'ECG: heart rate, waveform and lead off', 'Connect the ECG leads to the ProSim 8 (the most leads the monitor supports). The simulator is set to ECG sinus rhythm, 60 bpm, 1 mV.\n1. Enter the HR shown on the monitor (60 ±1 bpm).\n2. Check the ECG waves are displayed correctly without noise.\n3. Disconnect each lead in turn and check the matching lead off message appears. Reconnect all leads.', {
      who: 'A', rate: 60, ampl: '1.00', monitor: { enabled: true, label: 'Heart rate on monitor (60 ±1)', unit: 'bpm', lo: 59, hi: 61 },
      extra: [pf('ECG waves are displayed correctly without noise.'), pf('ECG Lead Off alarm appears correctly for each lead.')] }),
    step('ecg-cal', 'ps_perf', 'ECG: calibration square wave', 'The simulator outputs a square wave (performance). Set the ECG filter on the monitor to Diagnostic and compare the wave with the wave scale.', {
      wave: 'SQUARE=2.0', monitor: { enabled: true, label: 'The difference between the amplitude of the ECG square wave and that of the wave scale is not greater than 5 %.', unit: '', lo: '', hi: '' } }),
    step('ecg-paced', 'ps_paced', 'ECG: paced signals', 'The simulator outputs a paced signal. Set Paced to Yes on the monitor and check the pace pulse marks on the screen.', {
      wave: 'ASY', ampl: '', monitor: { enabled: true, label: 'Paced signals are detected and pace pulse marks are displayed when [Paced] is set to [Yes].', unit: '', lo: '', hi: '' } }),
    step('resp', 'ps_resp', 'Respiration', 'The simulator outputs respiration at 20 rpm on the ECG leads. Verify the Resp wave is not distorted and enter the Resp rate shown on the monitor (20 ±2).', {
      rate: 20, monitor: { enabled: true, label: 'Resp rate on monitor (20 ±2)', unit: 'rpm', lo: 18, hi: 22 }, extra: [pf('The Resp wave is not distorted.')] }),
    step('spo2', 'check', 'SpO2', 'Connect the SpO2 sensor to the monitor and set [Patient Cat.] to [Adu] and [PR Source] to [SpO2]. Apply the sensor to a finger of a healthy person. A simulator cannot assess SpO2 accuracy.', {
      items: ['A Pleth wave and PR value are displayed.', 'With the sensor removed from the finger, an SpO2 Sensor Off alarm is triggered.'],
      readings: [reading('Displayed SpO2 on a healthy finger (95–100 %)', '%', 95, 100)] }),
    step('nibp-leak', 'check', 'NIBP leakage test', 'Do this before the NIBP accuracy test. Set [Patient Cat.] to [Adu], connect the NIBP cuff and wrap it around a rigid cylinder. Select Main Menu > Maintenance > (password) > Module > NIBP > NIBP Leakage Test.', { items: [
      'NIBP leakage test: the cuff deflates by itself after about 20 s and no [NIBP Pneumatic Leak] message is shown.',
      'Manual leakage test (only if a leak is suspected, otherwise N/A): raise the pressure to 250 mmHg, wait 5 s, and the loss over the next 60 s is not greater than 6 mmHg.',
      'NIBP cuff testing: test the available cuffs for leakage using the monitor.'] }),
    step('nibp', 'ps_gauge', 'NIBP accuracy', 'The ProSim 8 is the reference gauge: it reads the pressure and shows it here; it doesn’t pump.\n1. Connect the monitor’s NIBP hose to the ProSim 8 pressure port through a T-piece with a rigid vessel (or cuff around a cylinder) and a hand bulb.\n2. Select Main Menu > Maintenance > User Maintenance > Module Maintenance > NIBP Accuracy Test.\n3. At 0 mmHg enter what the monitor shows; pump to 50 mmHg and enter it; then pump to 200 mmHg and enter it. Each must be within ±3 mmHg.', {
      monitor: { enabled: true, label: 'Monitor reading with the ProSim at 0 mmHg (−3 to +3)', unit: 'mmHg', lo: -3, hi: 3 },
      extra: [reading('Monitor reading with the ProSim at 50 mmHg (47–53)', 'mmHg', 47, 53), reading('Monitor reading with the ProSim at 200 mmHg (197–203)', 'mmHg', 197, 203)] }),
    step('temp', 'ps_temp', 'Temperature', 'The simulator outputs 37.0 °C. Check each temperature channel on the monitor. Mark channel 2 N/A if it is not fitted.', {
      t: '37.0', monitor: { enabled: true, label: 'Temp channel 1 on monitor (37 ±0.1)', unit: '°C', lo: 36.9, hi: 37.1 }, extra: [reading('Temp channel 2 on monitor (37 ±0.1)', '°C', 36.9, 37.1)] }),
    step('ibp-zero', 'ps_custom', 'IBP: zero', 'Only if IBP is fitted; otherwise skip the IBP steps. Connect the IBP cables from ProSim BP1 and BP2 to the monitor. The simulator sets both channels to 0 mmHg. Zero each IBP channel on the monitor now, then go on. Mark channel 2 N/A if it is not fitted.', {
      text: 'IBPS=1,+000\nIBPS=2,+000', monitor: { enabled: true, label: 'IBP channel 1 zeroed on the monitor', unit: '', lo: '', hi: '' }, extra: [pf('IBP channel 2 zeroed on the monitor')] }),
    step('ibp-static', 'ps_custom', 'IBP: static pressure, both channels', 'The simulator sets both ProSim channels to 200 mmHg. Enter what the monitor shows (200 ±4 mmHg). Mark channel 2 N/A if it is not fitted.', {
      text: 'IBPS=1,+200\nIBPS=2,+200', monitor: { enabled: true, label: 'IBP channel 1 on monitor (200 ±4)', unit: 'mmHg', lo: 196, hi: 204 }, extra: [reading('IBP channel 2 on monitor (200 ±4)', 'mmHg', 196, 204)] }),
    step('ibp-art', 'ps_custom', 'IBP: ART wave', 'The simulator outputs an arterial wave at 120/80 on both ProSim channels. Set each monitor IBP channel’s label to ART and wait a few seconds for it to settle.', {
      text: 'IBPW=1,ART\nIBPW=2,ART\nIBPP=1,120,080\nIBPP=2,120,080', monitor: { enabled: true, label: 'ART wave shown correctly on IBP channel 1 (about 120/80)', unit: '', lo: '', hi: '' }, extra: [pf('ART wave shown correctly on IBP channel 2 (about 120/80)')] }),
    step('ibp-lv', 'ps_custom', 'IBP: LV wave', 'The simulator outputs a left-ventricle wave at 120/0 on both ProSim channels. Set each monitor IBP channel’s label to LV (or P1 / P2) and wait a few seconds for it to settle.', {
      text: 'IBPW=1,LV\nIBPW=2,LV\nIBPP=1,120,000\nIBPP=2,120,000', monitor: { enabled: true, label: 'LV wave shown correctly on IBP channel 1 (about 120/0)', unit: '', lo: '', hi: '' }, extra: [pf('LV wave shown correctly on IBP channel 2 (about 120/0)')] }),
    step('co2', 'check', 'Sidestream CO2 test', 'Only if sidestream CO2 is fitted; otherwise skip this step. Wait for the CO2 warm-up.\n1. Block the gas inlet of the module or watertrap and check for the CO2 Filterline Err alarm; read the flow in [User Maintenance] > [Maintain CO2] > [Calibrate CO2].\n2. Apply 6 % CO2 calibration gas and enter the displayed CO2.', {
      items: ['Leak test: with the gas inlet blocked, the sidestream CO2 flowrate is slower than 10 ml/min and a CO2 Filterline Err alarm is given (no leakage).'],
      readings: [reading('Displayed CO2 with 6 % gas (6.0 ±0.3 %)', '%', 5.7, 6.3)] }),
    step('recorder', 'check', 'Recorder', 'Only if a recorder is fitted; otherwise mark N/A. Load paper first.', { items: [
      'Print an ECG waveform: the recorder prints correctly and the printout is clear, with no dropouts or other print anomalies.',
      'With the recorder set to a fault such as out of paper, the monitor gives the matching prompt; after the fault is removed the recorder works correctly.'] }),
    step('network-battery', 'check', 'Network, battery and production test', 'Run the production test under factory maintenance.', { items: [
      'Network: the monitor can print over the network.',
      'Network: the network printer correctly prints ECG reports.',
      'Battery: the monitor operates correctly from battery power when external AC power fails.',
      'Battery: the operating time of the battery meets the product specification.',
      'Production test: all tests pass.'] }),
  ],
}

fs.mkdirSync(outDir, { recursive: true })
const ids = template.steps.map((s) => s.id)
if (new Set(ids).size !== ids.length) throw new Error('duplicate step ids')
const file = 'Mindray uMEC12 Patient Monitor - Test Bench template.json'
fs.writeFileSync(path.join(outDir, file), JSON.stringify({ format: 'chs-test-bench-template', version: 1, template }, null, 1) + '\n', 'utf8')
console.log(file, template.steps.length, 'steps')
