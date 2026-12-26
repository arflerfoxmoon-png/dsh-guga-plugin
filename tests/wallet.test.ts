import { expect, it } from 'vitest'
import { walletOf } from '../src/host/telemetry.ts'
import { defaultCurrency } from '../src/host/pricing.ts'

it('keeps image and request packages in native units and calculates only missing amounts', () => {
  const wallet = walletOf({
    user: { username: 'tester' }, wallet: { quota: 500000, used_quota: 1000000, request_count: 12 },
    packages: [
      { id: 1, name: '生图套餐', meter: 'images', total_amount: '60', remain_amount: 0, used_amount: 4, end_time: 1700000000 },
      { id: 2, name: '次卡', meter: 'requests', total_amount: 200, used_amount: '32', end_time: 4102444800000 },
      { id: 3, name: '额度', meter: 'base_quota', total_amount: 500000, remain_amount: 250000 },
      { id: 4, name: '未知计量', total_amount: 30, remain_amount: 15 },
    ],
    subscriptions: [{ id: 1, plan_name: '订阅', quota_limit: 1000000, quota_used: 500000 }],
  }, defaultCurrency)
  expect(wallet).toMatchObject({
    username: 'tester', balance: 7.3, used: 14.6, requests: 12,
    packages: [
      { meter: 'images', remaining: 0, total: 60, status: 'expired' },
      { meter: 'requests', remaining: 168, total: 200, status: 'active' },
      { meter: 'base_quota', total: 7.3, remaining: 3.65 },
      { meter: 'units', total: 30, remaining: 15 },
    ],
    subscriptions: [{ name: '订阅', remaining: 7.3, total: 14.6 }],
  })
})

it('still understands nested quota packages and does not invent a missing balance', () => {
  const { packages } = walletOf({ packages: [
    { package: { title: '旧套餐', total_quota: 500000, used_quota: 550000 } },
    { name: '无数据', status: 'expired' },
  ] }, defaultCurrency)
  expect(packages[0]).toMatchObject({ name: '旧套餐', total: 7.3, remaining: 0 })
  expect(packages[1]).toMatchObject({ remaining: undefined, total: undefined, status: 'expired' })
})

it('distinguishes stopped plans, ISO expiry and open-ended plans', () => {
  const { packages } = walletOf({ packages: [
    { status: 'stopped', remain_amount: 18, end_time: 4102444800 },
    { expiry: '2020-02-10', meter_mode: 'requests', remain_amount: '0' },
    { end_time: '0', total_amount: 30 },
  ] }, defaultCurrency)
  expect(packages).toMatchObject([
    { status: 'stopped', remaining: 18 },
    { status: 'expired', meter: 'requests', expiry: '2020-02-10', remaining: 0 },
    { status: 'active', expiry: undefined },
  ])
})
