// src/pointzero/manifest/index.js — the manifest the running app reads.
//
// import.meta.glob collects every *.pz.json at build time, so the bundle
// carries the manifest generated from the same files the CI gate checks
// (AW-2). Copilot, Help and the inline term tooltips read it from here and
// nowhere else.

import { mergeManifest, indexManifest, manifestVersion } from './manifest.js'

const files = import.meta.glob('../**/*.pz.json', { eager: true, import: 'default' })

export const { manifest, errors } = mergeManifest(files)
export const lookup = indexManifest(manifest)
export const version = manifestVersion(manifest)
