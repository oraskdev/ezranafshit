# Load profiles

Status: local simulation only. Nothing here is production capacity.

## What was run

`pnpm load <users>` (`scripts/load.ts`): each virtual user starts a text session, sends three turns and ends. Target: one Node.js process (`next start`) on the build machine with local PostgreSQL 16 and Redis 7, **fake providers** (the script refuses to run against a paid model). 200 concurrent virtual users.

| Profile | Status | Duration | Requests | Throughput | Turn p50 / p95 / max | Errors | Notes |
|---|---|---|---|---|---|---|---|
| 100 users | RUN 2026-12-17 | 2.3 s | 500 | 219 req/s | 427 / 606 / — ms | 0 | `reports/load-100.json` |
| 1,000 users | RUN 2026-12-17 | 13.5 s | 5,000 | 371 req/s | 676 / 1,195 / 1,610 ms | 0 | `reports/load-1000.json` |
| 10,000 users | **NOT RUN** | — | — | — | — | — | exceeds the isolated capacity available; needs an authorised, sized environment |
| 100,000 users | **NOT RUN** | — | — | — | — | — | same |

Observed during the 1,000-user run: server memory peaked at about 440 MB RSS, PostgreSQL connections peaked at 11 (pool limit 10 plus the sampler), about 2,500 keys in Redis at peak.

## First bottleneck

The single Node.js process. Each turn performs several small PostgreSQL upserts for aggregate counters through a pool of 10 connections, plus session reads and writes in Redis. With fake providers, turn latency under load is queueing in that process and pool, not model time. With real providers the model and speech services will dominate latency and their rate limits become the first ceiling.

## What limits scale, in order

1. Provider rate limits and spend caps (see [COST_MODEL](COST_MODEL.md)): the hard ceiling on simultaneous conversations.
2. One process per instance: scale horizontally. Replicas are stateless; sessions and rate limits live in Redis.
3. PostgreSQL connections: pool is 10 per instance; add a pooler before going past a handful of instances.
4. Per-event counter upserts: batch them in memory and flush every few seconds before high volume.
5. Voice turns hold a request open for the whole reply; plan instance count by concurrent voice turns.

## Registered or monthly users versus simultaneous calls

These are different quantities. A planning identity, not a measurement:

`simultaneous conversations ≈ conversations per day × average minutes ÷ 1,440 × peak factor`

With the brief's illustrative 15-minute conversations and an assumed peak factor of 4: 1,000 conversations a day ≈ 42 simultaneous at peak; 100,000 a day ≈ 4,200. A million monthly users who each talk once a month is about 33,000 conversations a day ≈ 1,400 simultaneous at peak. The peak factor is an assumption to replace with measured traffic.

## Before claiming any capacity

Run the 10,000 and 100,000 profiles in an isolated environment sized for them, with realistic provider latency injected, and record duration, throughput, p95, errors, memory, connection ceilings and the first bottleneck in this file.
