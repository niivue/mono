import { describe, expect, test } from 'bun:test'

import { getFileExt, safeErrorMessage } from './NVLoader'

describe('getFileExt', () => {
  test('ignores query strings and hash fragments for URL inputs', () => {
    expect(getFileExt('/volumes/fibsem/raw.nii.gz?level=0&bbox=1,2,3')).toBe(
      'NII',
    )
    expect(getFileExt('/volumes/fibsem/raw.nii.gz#frame')).toBe('NII')
    expect(getFileExt('/meshes/cortex.iwm.cbor?token=abc')).toBe('IWM.CBOR')
  })
})

test('safeErrorMessage hides the rest of a URL that extends a known one', () => {
  for (const url of [
    'https://h/a b.nii?x=1',
    'https://h/a.nii?x=1',
    '/a b?x=1',
  ])
    expect(safeErrorMessage(new Error(`GET ${url}&sig=SECRET: 403`), url)).toBe(
      `GET ${url.split('?')[0].replace('https://h/a b', 'https://h/a%20b')}: 403`,
    )
  // A known URL that is only the folder keeps the file's name.
  expect(
    safeErrorMessage(
      new Error('no https://u:p@h/d/x.nii?s=1'),
      'https://u:p@h/d',
    ),
  ).toBe('no https://h/d/x.nii')
})
