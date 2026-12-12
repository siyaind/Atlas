import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('Published priority chart inputs and independent Gno expectations agree', () => {
  const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const fixture = JSON.parse(source('../fixtures/priority.json'))
  const expected = fixture.map(({ recovery, senior, junior }) => [recovery, senior, junior])
  assert.deepEqual(
    expected.map((row) => row[0]),
    [240, 215, 200, 160, 90],
  )
  const vectors = source('../chain/atlas/series_test.gno').split('var priorityCases =')[1].split('\n}')[0]
  const triples = [...vectors.matchAll(/\{(\d+),\s*(\d+),\s*(\d+)\}/g)].map((m) => m.slice(1).map(Number))
  assert.deepEqual(triples, expected)
  for (const [recovery, senior, junior] of triples) {
    assert.equal(senior + junior, recovery)
    assert.equal(senior, Math.min(103, recovery))
    assert.equal(junior, Math.max(0, recovery - 103))
  }
})
