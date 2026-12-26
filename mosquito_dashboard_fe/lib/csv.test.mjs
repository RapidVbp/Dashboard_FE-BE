// Run: node --test lib/csv.test.mjs   (Node 23.6+ reads the .ts directly)
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCsvHead } from './csv.ts'

test('parseCsvHead: quotes, CRLF, BOM, blank lines, row limit', () => {
  const csv = '\uFEFFa,b,c\r\n1,"x, y",3\r\n\r\n2,"say ""hi""","multi\nline"\n3,z,\n4,w,9\n'
  const { header, rows } = parseCsvHead(csv, 3)
  assert.deepEqual(header, ['a', 'b', 'c'])
  assert.deepEqual(rows, [['1', 'x, y', '3'], ['2', 'say "hi"', 'multi\nline'], ['3', 'z', '']])
})

test('parseCsvHead: last line without newline, empty input', () => {
  assert.deepEqual(parseCsvHead('h1,h2\nv1,v2', 5), { header: ['h1', 'h2'], rows: [['v1', 'v2']] })
  assert.deepEqual(parseCsvHead('', 5), { header: [], rows: [] })
})
