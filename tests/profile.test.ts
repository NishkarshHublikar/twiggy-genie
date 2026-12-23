import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultProfile, profileErrors, readSavedProfile } from '../packages/shared/src/profile.ts'

test('a completed food profile round-trips through storage', () => {
  const profile = { ...defaultProfile(), address: '12 Market Road', city: 'Pune', diet: 'jain' as const, allergens: ['peanut'], budget: 350 }
  assert.deepEqual(profileErrors(profile), [])
  assert.deepEqual(readSavedProfile(JSON.stringify(profile)), profile)
})

test('incomplete and invalid profiles show useful form errors', () => {
  const profile = { ...defaultProfile(), city: 'Unknown', budget: 0, allergens: ['unknown'] }
  assert.equal(profileErrors(profile).length, 4)
})

test('missing or unreadable saved preferences use defaults', () => {
  assert.deepEqual(readSavedProfile(null), defaultProfile())
  assert.deepEqual(readSavedProfile('{'), defaultProfile())
  assert.deepEqual(readSavedProfile('null'), defaultProfile())
  assert.deepEqual(readSavedProfile('{}'), defaultProfile())
})
