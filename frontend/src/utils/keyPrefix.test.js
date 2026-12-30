import assert from 'node:assert/strict'
import test from 'node:test'
import { commonKeyPrefix, prefixCandidates } from './keyPrefix.js'

test('prefix suggestion respects namespaces, literal names and complete Unicode characters', () => {
  assert.equal(commonKeyPrefix(['user:group:100', 'user:group:101']), 'user:group:')
  assert.equal(commonKeyPrefix(['cache_1', 'cache_2']), 'cache_')
  assert.equal(commonKeyPrefix(['demo:one']), 'demo:')
  assert.equal(commonKeyPrefix(['单个']), '')
  assert.equal(commonKeyPrefix(['a', 'b']), '')
  assert.equal(commonKeyPrefix(['a', 'ab']), '')
  assert.equal(commonKeyPrefix(['😃x', '😎y']), '')
  assert.equal(commonKeyPrefix(['😃x', '😃y']), '😃')
})

test('only explicit add mode accepts an empty original prefix', () => {
  const keys = ['order:1', 'user:2', 'user:3']
  assert.deepEqual(prefixCandidates(keys, 'add', ''), keys)
  assert.deepEqual(prefixCandidates(keys, 'replace', ''), [])
  assert.deepEqual(prefixCandidates(keys, 'replace', 'user:'), ['user:2', 'user:3'])
  assert.deepEqual(prefixCandidates(keys, 'replace', 'User:'), [])
  assert.deepEqual(prefixCandidates(keys, 'unknown', ''), [])
})
