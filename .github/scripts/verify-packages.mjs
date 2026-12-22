// Run in the merged artifact directory. Never use a path from a downloaded
// checksum file as input: require exactly the five expected package names.
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs'

const groups = {
  'macos-arm64': ['LiteRedis-macos-arm64.dmg'],
  'macos-amd64': ['LiteRedis-macos-amd64.dmg'],
  'linux-amd64': ['LiteRedis-linux-amd64.tar.gz'],
  'windows-amd64': ['LiteRedis-amd64-installer.exe', 'LiteRedis.exe'],
}
const manifest = []
for (const [group, names] of Object.entries(groups)) {
  const lines = readFileSync(`${group}.sha256`, 'ascii').trimEnd().split(/\r?\n/)
  if (lines.length !== names.length) throw new Error(`Unexpected checksum count: ${group}`)
  for (const [i, name] of names.entries()) {
    const file = statSync(name)
    if (!file.isFile() || !file.size) throw new Error(`Missing or empty: ${name}`)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(name)) hash.update(chunk)
    const line = `${hash.digest('hex')}  ${name}`
    if (lines[i] !== line) throw new Error(`Package or checksum mismatch: ${name}`)
    console.log(line)
    manifest.push(line)
  }
}
writeFileSync('SHA256SUMS', manifest.join('\n') + '\n')
