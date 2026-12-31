import assert from 'node:assert/strict'
import test from 'node:test'
import type { Order, Unit } from '../contract'
import { orderMark } from './insignia'

const orders = new Map<number, Order>([
  [1, 'guard'],
  [2, 'attack'],
  [3, 'advance'],
  [4, 'defend'],
  [5, 'move'],
  [6, 'stop'],
])
const column = (...ids: number[]) => ids.map((commander) => ({ commander, supplied: true }) as Unit)
test('tactical insignia use the current brigade order, combat or interrupted supply', () => {
  for (const id of [1, 4]) assert.equal(orderMark(column(id), true, orders, true), 'guard')
  for (const id of [2, 3]) assert.equal(orderMark(column(id), true, orders, false), 'attack')
  for (const id of [5, 6, 7]) assert.equal(orderMark(column(id), true, orders, false), undefined)
  assert.equal(orderMark(column(5), true, orders, true), 'attack')
  const mixed = column(2, 1)
  assert.equal(orderMark(mixed, true, orders, false), 'attack')
  mixed[1].supplied = false
  assert.equal(orderMark(mixed, true, orders, true), 'cut')
})
test('foreign orders and supply never leak into insignia even on a shared stack', () => {
  const mixed = column(1, 3)
  mixed[0].supplied = false
  assert.equal(orderMark(mixed, false, orders, false), undefined)
  assert.equal(orderMark(mixed, false, orders, true), 'attack')
})
