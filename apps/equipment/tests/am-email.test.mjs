// npm test -w apps/equipment — the account manager's email on New loan and Edit: always their own from the team,
// never typed, and the loan form is only emailed to someone on the team (never a customer).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTeamEmail, managerEmail, newLoanProblem } from '../src/model.js'

const team = [
  { name: 'Tama Brown', email: 'Tama.Brown@chs.nz ', role: 'am' },
  { name: 'Kiri Moana', email: 'kiri@chs.nz', role: 'service' },
  { name: 'No Email', email: '', role: 'am' },
]

test('the account manager’s email is theirs from the team: by name, else by the email the loan was made with', () => {
  assert.equal(managerEmail('Tama Brown', '', team), 'Tama.Brown@chs.nz')
  assert.equal(managerEmail(' tama brown ', '', team), 'Tama.Brown@chs.nz', 'case and end spaces aside')
  assert.equal(managerEmail('Jess B', 'kiri@chs.nz', team), 'kiri@chs.nz', 'a name from before, found by the loan’s email')
  assert.equal(managerEmail('Tama Brown', 'buyer@hospital.nz', team), 'Tama.Brown@chs.nz', 'the team’s, not what the loan had')
  assert.equal(managerEmail('Someone Else', 'buyer@hospital.nz', team), '', 'a customer’s address is never given back')
  assert.equal(managerEmail('No Email', '', team), '')
  assert.equal(managerEmail('', '', team), '')
})

test('a loan form goes only to an address on the team', () => {
  assert.equal(isTeamEmail('tama.brown@chs.nz', team), true)
  assert.equal(isTeamEmail(' KIRI@chs.nz ', team), true)
  assert.equal(isTeamEmail('buyer@hospital.nz', team), false)
  assert.equal(isTeamEmail('', team), false, 'nothing is not an address, even with someone on the team without one')
  assert.equal(isTeamEmail('tama.brown@chs.nz', []), false, 'no team loaded: nobody')
})

test('New loan can’t be made for an account manager with no email on the team', () => {
  const f = { loanTo: 'Nelson', location: 'ICU', startDate: '2026-12-18', endDate: '2026-12-24', am: 'No Email', jobType: 'Repair', island: 'South' }
  assert.match(newLoanProblem({ ...f, email: managerEmail(f.am, '', team) }), /no email for this account manager/)
  assert.equal(newLoanProblem({ ...f, am: 'Tama Brown', email: managerEmail('Tama Brown', '', team) }), '')
})
