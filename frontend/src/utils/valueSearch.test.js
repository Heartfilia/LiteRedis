import test from 'node:test'
import assert from 'node:assert/strict'
import { runValueSearch, valueCandidates, validValueQuery, formatSearchBytes, valueLimits, matchGroup, selectedMatch } from './valueSearch.js'

const keys = Array.from({ length: 35 }, (_, i) => ({ name: `demo:${i}`, type: 'string' }))
const reply = batch => ({ read_bytes: 2048, delay_ms: 80, rows: batch.map(({ name, type }) => ({ key: name, type, state: 'miss' })) })
const options = { environment: 'development', send: reply, current: () => true, pause: async () => {}, progress: () => {} }

test('value candidates use loaded groups, exact case-sensitive prefixes and type, deduplicating by name', () => {
  const extra = { name: 'demo:*', type: 'hash' }
  const sessions = [{ keys: [keys[1], extra] }, { keys: [keys[1], keys[2]] }]
  assert.deepEqual(valueCandidates(sessions, '', ''), [keys[1], extra, keys[2]])
  assert.deepEqual(valueCandidates(sessions, 'demo:*', ''), [extra])
  assert.deepEqual(valueCandidates(sessions, 'Demo:', ''), [])
  assert.deepEqual(valueCandidates(sessions, 'demo:', 'string'), [keys[1], keys[2]])
})

test('literal text budget counts UTF-8 bytes and excludes blank searches', () => {
  for (const q of ['', '  ', '\t', '上'.repeat(171)]) assert.equal(validValueQuery(q), false)
  for (const q of ['a'.repeat(512), 'a.*', ' 上海 ']) assert.equal(validValueQuery(q), true)
})

test('value search sends sequential batches with a pause and reports unsafe names without sending them', async () => {
  const calls = [], processed = []
  const tooLong = { name: '名'.repeat(1400), type: 'string' }
  const input = [tooLong, ...keys, { name: 'bad\uFFFD', type: 'string' }]
  const result = await runValueSearch(input, { ...options,
    send: batch => { calls.push(batch.length); return reply(batch) }, pause: async () => calls.push('pause'),
    progress: rows => processed.push(...rows),
  })
  assert.equal(result, 'done')
  assert.deepEqual(calls, [15, 'pause', 16, 'pause', 4])
  assert.deepEqual(processed.map(r => r.key), input.map(k => k.name))
  assert.equal(processed.filter(r => r.state === 'name').length, 2)
})

test('value search rejects invalid ranges and malformed or reordered replies', async () => {
  const fail = () => assert.fail('should not be called')
  for (const range of [[], Array(valueLimits('development').keys + 1).fill(keys[0])]) {
    assert.equal(await runValueSearch(range, { ...options, send: fail }), 'invalid')
  }
  for (const send of [() => null, () => { throw Error('network') }, b => reply(b.slice(1)), b => reply([...b].reverse()),
    b => ({ ...reply(b), rows: reply(b).rows.map(row => ({ ...row, state: 'match' })) })]) {
    assert.equal(await runValueSearch(keys, { ...options, send, progress: fail }), 'failed')
  }
})

test('locally skipped names do not count towards server offsets or trigger empty requests', async () => {
  const skip = { name: '', type: 'string' }
  const calls = [], reports = []
  const input = [skip, ...keys.slice(0, 18)]
  const status = await runValueSearch(input, { ...options,
    send: (batch, offset, total) => {
      calls.push([batch.length, offset, total])
      return reply(batch)
    },
    progress: batch => reports.push(...batch),
  })
  assert.equal(status, 'done')
  assert.deepEqual(calls, [[15, 0, 18], [3, 15, 18]])
  assert.equal(reports[0].state, 'name')
  assert.equal(await runValueSearch([skip], { ...options, send: () => assert.fail('nothing readable') }), 'done')
})

test('late and cancelled batches cannot append results or start more reads', async () => {
  let current = true, sent = 0, done = 0
  const result = await runValueSearch(keys, { ...options, current: () => current,
    send: batch => { if (++sent === 2) current = false; return reply(batch) }, progress: rows => { done += rows.length },
  })
  assert.equal(result, 'stopped')
  assert.equal(sent, 2)
  assert.equal(done, valueLimits('development').batch)
})

test('environment limits apply before fetching, unlabelled profiles use staging', async () => {
  assert.deepEqual(valueLimits(''), valueLimits('staging'))
  for (const [environment, n, batch, interval, kib, mib] of [
    ['development', 1000, 16, 80, 128, 32], ['staging', 500, 10, 150, 128, 16], ['production', 100, 5, 300, 64, 5],
  ]) {
    assert.deepEqual(valueLimits(environment), { keys: n, batch, interval, perKeyKiB: kib, bytes: mib << 20 })
    let calls = 0
    const result = await runValueSearch(Array(n + 1).fill(keys[0]), { ...options, environment, send: () => { calls++ } })
    assert.equal(result, 'invalid')
    assert.equal(calls, 0)
  }
  assert.equal(formatSearchBytes(0), '0 B')
  assert.equal(formatSearchBytes(2048), '2 KiB')
  assert.equal(formatSearchBytes((5 << 20) - 1), '4.99 MiB')
  assert.equal(formatSearchBytes(5 << 20), '5 MiB')
})

test('production applies measured backoff and stops before the next batch at the response cap', async () => {
  const calls = [], waits = [], amounts = []
  const result = await runValueSearch(keys, { ...options, environment: 'production',
    send: (batch, offset, total) => {
      calls.push([batch.length, offset, total])
      return { ...reply(batch), delay_ms: 600, read_bytes: offset ? 5 << 20 : 4096 }
    },
    pause: ms => waits.push(ms), progress: (_, bytes) => amounts.push(bytes),
  })
  assert.equal(result, 'budget')
  assert.deepEqual(calls, [[5, 0, 35], [5, 5, 35]])
  assert.deepEqual(waits, [600])
  assert.deepEqual(amounts, [4096, 5 << 20])
})

test('an interrupted batch reports bytes but does not become a miss; invalid counters stop the run', async () => {
  for (const code of ['timeout', 'budget', 'failed']) {
    const reports = []
    const result = await runValueSearch(keys, { ...options,
      send: (batch, offset) => offset ? { code, read_bytes: 32 << 20 } : reply(batch),
      progress: (rows, bytes) => reports.push([rows.length, bytes]),
    })
    assert.equal(result, code)
    assert.deepEqual(reports, [[16, 2048], [0, 32 << 20]])
  }
  for (const malformed of [{ read_bytes: 0 }, { read_bytes: 1.5 }, { read_bytes: 33 << 20 }, { delay_ms: 0 }, { delay_ms: 2001 }]) {
    const result = await runValueSearch(keys, { ...options, send: (batch, offset) => offset ? { ...reply(batch), ...malformed } : reply(batch) })
    assert.equal(result, 'failed')
  }
})

test('an exact budget boundary keeps a complete batch and skips the next pause', async () => {
  for (const [count, code] of [[16, 'done'], [17, 'budget']]) {
    const reports = []
    const result = await runValueSearch(keys.slice(0, count), { ...options,
      send: batch => ({ ...reply(batch), code: count > 16 ? 'budget' : '', read_bytes: 32 << 20 }),
      pause: () => assert.fail('no further batches allowed'),
      progress: (rows, bytes) => reports.push([rows.length, bytes]),
    })
    assert.equal(result, code)
    assert.deepEqual(reports, [[16, 32 << 20]])
  }
})

test('a key has one result and a separate cursor over its retained occurrences', async () => {
  const first = { kind: 'text', offset: 1, match: 'x', anchor: '123' }
  const row = { ...first, state: 'match', key: 'demo:0', type: 'string', match_count: 92, additional: [{ ...first, offset: 4, match: 'X' }] }
  const groups = []
  const status = await runValueSearch(keys.slice(0, 1), { ...options,
    send: batch => ({ ...reply(batch), rows: [row] }), progress: rows => groups.push(...rows.map(matchGroup)),
  })
  assert.equal(status, 'done')
  assert.equal(groups.length, 1)
  assert.equal(groups[0].count, 92)
  assert.equal(groups[0].matches.length, 2)
  assert.equal(selectedMatch(groups[0]).match, 'x')
  groups[0].index = 1
  assert.equal(selectedMatch(groups[0]).offset, 4)
  assert.equal(selectedMatch(groups[0]).key, 'demo:0')
  assert.equal(selectedMatch(groups[0]).match, 'X')
  assert.equal(row.offset, 1)
})

test('a malformed match or too many excerpts rejects the entire batch', async () => {
  const first = { kind: 'text', offset: 1, match: 'a', anchor: 'abc' }
  const row = { ...first, state: 'match', key: 'demo:0', type: 'string', match_count: 10, additional: [{ ...first, offset: 2 }] }
  for (const bad of [
    { match_count: undefined }, { match_count: 1 }, { match_count: 2.5 }, { match_count: Infinity },
    { state: 'miss' }, { state: 'binary' }, { additional: [null] }, { additional: {} },
    { additional: [{ ...first, offset: 0 }] }, { additional: [{ ...first, kind: 'score' }] },
    { additional: [{ ...first, anchor: null }] }, { additional: [{ ...first, match: '' }] },
    { match_count: 21, additional: Array(20).fill(first) }, { additional: Array(9).fill({ ...first, match: 'a'.repeat(512) }) },
  ]) {
    const result = await runValueSearch(keys.slice(0, 2), { ...options,
      send: batch => ({ ...reply(batch), rows: [{ ...row, ...bad }, reply(batch).rows[1]] }),
      progress: () => assert.fail('no partial results'),
    })
    assert.equal(result, 'failed')
  }
})
