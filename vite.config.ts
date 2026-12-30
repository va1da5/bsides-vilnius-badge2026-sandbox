import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// `pnpm phone`: HTTPS with a certificate made here, because phones give the motion sensor to secure pages only.
function certificate() {
  const key = 'node_modules/.phone-key.pem', cert = 'node_modules/.phone-cert.pem'
  if (!existsSync(cert))
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-subj', '/CN=badge-simulator', '-keyout', key, '-out', cert], { stdio: 'pipe' })
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

export default defineConfig(({ mode }) => (mode === 'phone' ? { preview: { host: true, https: certificate() } } : {}))
