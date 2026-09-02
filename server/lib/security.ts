import { createHash, createHmac, randomBytes } from 'node:crypto'
import argon2 from 'argon2'

export const createSessionToken = () => randomBytes(32).toString('base64url')

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex')

export const hashIpAddress = (ip: string | undefined, secret: string) =>
  ip ? createHmac('sha256', secret).update(ip).digest('hex') : null

export const hashPassword = (password: string) =>
  argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
  })

export const verifyPassword = (hash: string, password: string) =>
  argon2.verify(hash, password)
