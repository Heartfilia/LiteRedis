import { readFileSync, writeFileSync } from 'node:fs'

// Only the disposable release checkout is changed. The full tag, including
// prerelease suffixes, is passed separately to main.AppVersion by Wails.
const match = /^v(\d+\.\d+\.\d+)(?:[-+][0-9A-Za-z.+-]+)?$/.exec(process.env.LR_BUILD_VERSION || process.env.GITHUB_REF_NAME || '')
if (!match || match[1].split('.').some(n => Number(n) > 65535)) throw new Error('Invalid native version for release tag')
const config = JSON.parse(readFileSync('wails.json', 'utf8'))
config.info = { ...config.info, productVersion: match[1] }
writeFileSync('wails.json', JSON.stringify(config, null, 2) + '\n')
