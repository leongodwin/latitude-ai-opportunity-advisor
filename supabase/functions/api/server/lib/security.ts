import { createHash, createHmac, randomBytes } from 'node:crypto'
import { argon2id, argon2Verify } from 'hash-wasm'

export const createSessionToken = () => randomBytes(32).toString('base64url')

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex')

export const hashIpAddress = (ip: string | undefined, secret: string) =>
  ip ? createHmac('sha256', secret).update(ip).digest('hex') : null

export const hashPassword = (password: string) =>
  argon2id({
    password,
    salt: randomBytes(16),
    memorySize: 65_536,
    iterations: 3,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  })

export const verifyPassword = (hash: string, password: string) =>
  argon2Verify({ hash, password })
