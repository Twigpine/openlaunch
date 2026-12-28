# Changelog

## [1.3.0](https://github.com/Twigpine/openlaunch/compare/v1.2.0...v1.3.0) (2026-12-28)


### Features

* **projects:** add a project directory with views and clicks ([#175](https://github.com/Twigpine/openlaunch/issues/175)) ([7da6e88](https://github.com/Twigpine/openlaunch/commit/7da6e885bcbb781b5c8354885fbb092a7dddc105))


### Performance

* **posts:** memoised replies, paginated comments, persistent drafts ([#31](https://github.com/Twigpine/openlaunch/issues/31)) ([4a83716](https://github.com/Twigpine/openlaunch/commit/4a837167f62b6af6f4a753e6be8bd265df27c5fe))

## [1.2.0](https://github.com/Twigpine/openlaunch/compare/v1.1.2...v1.2.0) (2026-12-23)


### Features

* **mcp:** add a read-only MCP server for agents ([#152](https://github.com/Twigpine/openlaunch/issues/152)) ([0307896](https://github.com/Twigpine/openlaunch/commit/030789624a65b4c841a845cded21c5cfae9b6e43))
* **stats:** add public protocol stats page, JSON API and CSV ([#151](https://github.com/Twigpine/openlaunch/issues/151)) ([dbb5441](https://github.com/Twigpine/openlaunch/commit/dbb5441f5335176a5fa30e54fe69443dd23cdd06))


### Bug fixes

* **mcap:** keep made-up valuations out of Live, Gainers and Trending ([#173](https://github.com/Twigpine/openlaunch/issues/173)) ([2476b89](https://github.com/Twigpine/openlaunch/commit/2476b89654d0a0914bb2f427ce3ec09178807ef0))

## [1.1.2](https://github.com/Twigpine/openlaunch/compare/v1.1.1...v1.1.2) (2026-12-22)


### Bug fixes

* **api:** harden launch read paths — meta error shape, bounded holder swaps, finite count formatting ([#83](https://github.com/Twigpine/openlaunch/issues/83)) ([8571bcb](https://github.com/Twigpine/openlaunch/commit/8571bcbcc4bdfe7a12f07a04c7c593e453ff9305))
* **api:** harden presence + reported read paths and trust share formatting ([#84](https://github.com/Twigpine/openlaunch/issues/84)) ([e679c44](https://github.com/Twigpine/openlaunch/commit/e679c44ed62c5a20efe6cc1bb5be349b53de3f77))
* **rpc:** limit how many provider calls visitors can make ([#171](https://github.com/Twigpine/openlaunch/issues/171)) ([500c33c](https://github.com/Twigpine/openlaunch/commit/500c33ccfcd857c3efad0d44cf883b29c665fe35))

## [1.1.1](https://github.com/Twigpine/openlaunch/compare/v1.1.0...v1.1.1) (2026-12-22)


### Bug fixes

* **api:** charge wallet quotas only for fresh signed writes ([#153](https://github.com/Twigpine/openlaunch/issues/153)) ([9b9551f](https://github.com/Twigpine/openlaunch/commit/9b9551f6e8fabf2fe0c66469a159879812700fab))


### Performance

* **indexer:** scan each chain on its own schedule, once across machines ([#168](https://github.com/Twigpine/openlaunch/issues/168)) ([80f01a9](https://github.com/Twigpine/openlaunch/commit/80f01a968312d7ee3df3e78b3cfcd17c0f952332))
* **live:** share live reads between polls and page loads, poll every 15 s ([#170](https://github.com/Twigpine/openlaunch/issues/170)) ([4075275](https://github.com/Twigpine/openlaunch/commit/4075275b3946eed1257fe6ac41abc570f7c39293))

## [1.1.0](https://github.com/Twigpine/openlaunch/compare/v1.0.1...v1.1.0) (2026-12-22)


### Features

* **launch-details:** per‑launch metrics page and API ([#156](https://github.com/Twigpine/openlaunch/issues/156)) ([955d0de](https://github.com/Twigpine/openlaunch/commit/955d0de10a2f9a348700389650cdceb23e7e0315))


### Bug fixes

* **pairs:** sample pair prices by clock minute ([#162](https://github.com/Twigpine/openlaunch/issues/162)) ([fccdf9c](https://github.com/Twigpine/openlaunch/commit/fccdf9c9075067daf07ccf771269417440c2767d))


### Performance

* **fly:** one always-on shared-cpu-4x machine, a second on demand ([#163](https://github.com/Twigpine/openlaunch/issues/163)) ([3e8236e](https://github.com/Twigpine/openlaunch/commit/3e8236e55ee59d731ec6e321e7261396a3bf276c))

## [1.0.1](https://github.com/Twigpine/openlaunch/compare/v1.0.0...v1.0.1) (2026-11-13)


### Security

* **guard:** block changes to the release and deploy tooling ([2d7f45c](https://github.com/Twigpine/openlaunch/commit/2d7f45c7a1ada64ef72cb71d7a7495f8a8f7f450))

## [1.0.0](https://github.com/Twigpine/openlaunch/releases/tag/v1.0.0) (2026-11-13)

The first versioned release. The site footer shows the running version, linked to its release notes, and
`/api/health` reports the version and commit.

### Features

* **market cap:** the site's Market cap sort hides launches whose starting and current valuations are both $10M or more
  but have almost no outside trading; "Include all valuations" shows every launch, and the API keeps its order unless
  asked with `mcap=filtered` ([#89](https://github.com/Twigpine/openlaunch/pull/89), by @oniisanlabs)
* versioned releases, a guarded deploy, and the version in the footer ([#147](https://github.com/Twigpine/openlaunch/pull/147))

### Bug fixes

* **indexer:** the sync cursor never moves backwards with two indexers, missing traders are healed fairly, and a slow
  clean-up step no longer holds up indexing ([#114](https://github.com/Twigpine/openlaunch/pull/114), by @Ayush7614)

### Security

* **rpc:** RPC provider URLs are kept out of every error message and log line ([#146](https://github.com/Twigpine/openlaunch/pull/146))
* **api:** request bodies are size-capped before they are read, one trusted client-IP rule, and rate-limit buckets are
  evicted instead of wiped ([#113](https://github.com/Twigpine/openlaunch/pull/113), by @Ayush7614)
