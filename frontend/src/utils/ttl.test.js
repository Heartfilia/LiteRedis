import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_TTL_SECONDS, resolveTTL } from './ttl.js'

const relative = (amount, unit) => resolveTTL({ mode: 'relative', amount, unit })

test('TTL accepts positive whole units and a separate permanent action', () => {
  assert.equal(relative('15', 's'), 15)
  assert.equal(relative('30', 'm'), 1800)
  assert.equal(relative('1', 'h'), 3600)
  assert.equal(relative('7', 'd'), 604800)
  assert.equal(resolveTTL({ mode: 'permanent' }), -1)
  assert.equal(resolveTTL(-1), -1)
  assert.equal(resolveTTL(60), 60)
  assert.equal(relative(String(MAX_TTL_SECONDS), 's'), MAX_TTL_SECONDS)
})

test('TTL rejects zero, fractional units, exponents, bad input and duration overflow', () => {
  for (const amount of ['', ' ', '0', '00', '-1', '-0.5', '0.5', '1.0', '1e3', '0xff', '+2', '2s', ' 1', 'NaN', 'Infinity']) {
    assert.equal(relative(amount, 'm'), null, amount)
  }
  assert.equal(relative('1', 'ms'), null)
  assert.equal(relative('1', 'constructor'), null)
  assert.equal(relative(String(MAX_TTL_SECONDS), 'd'), null)
  for (const input of [undefined, null, true, '1', '-1', 0, -2, NaN, 1.5, MAX_TTL_SECONDS + 1, { mode: 'other' }]) {
    assert.equal(resolveTTL(input), null)
  }
})

test('Local TTL uses the current clock, rounds up and rejects past or normalized dates', () => {
  const now = new Date(2032, 1, 29, 10, 15, 10, 350).getTime()
  const at = (localTime) => resolveTTL({ mode: 'at', localTime }, now)
  assert.equal(at('2032-02-29T10:16'), 50)
  assert.equal(at('2032-02-29T10:15:11'), 1)
  for (const value of ['', '2032-02-29', '2032-02-29T10:15:10', '2032-02-29T10:15:00Z', '2032-02-30T12:00',
    '2032-03-03T24:00', '2032-03-03T12:12:60', '2032-03-03T12:12:00.1', '9999-01-01T00:00']) {
    assert.equal(at(value), null, value)
  }
})
