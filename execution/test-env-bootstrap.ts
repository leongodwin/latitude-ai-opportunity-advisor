import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { config as parseDotenv } from 'dotenv'

interface Options {
  database?: string
  envSource?: string
  appOrigin?: string
  port?: string
  apiProxyTarget?: string
  command: string[]
}

function parseArgs(argv: string[]): Options {
  const options: Options = { command: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--') {
      options.command = argv.slice(index + 1)
      break
    }
    if (value === '--database') {
      options.database = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--env-source') {
      options.envSource = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--app-origin') {
      options.appOrigin = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--port') {
      options.port = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--api-proxy-target') {
      options.apiProxyTarget = argv[index + 1]
      index += 1
      continue
    }
    throw new Error(`Unknown argument: ${value}`)
  }
  return options
}

function readEnvSource(path: string | undefined) {
  if (!path) return {}
  if (!existsSync(path)) {
    throw new Error('The supplied env source file does not exist')
  }
  return parseDotenv({ path, quiet: true }).parsed ?? {}
}

function buildDatabaseUrl(sourceUrl: string, database: string) {
  if (!/^latitude_[a-z0-9_]+_test$/.test(database)) {
    throw new Error('Refusing to run without an explicit latitude_*_test database name')
  }
  const url = new URL(sourceUrl)
  url.pathname = `/${database}`
  return url.toString()
}

function buildEnvironment(options: Options) {
  const source = readEnvSource(options.envSource)
  const sourceDatabaseUrl = source.DATABASE_URL ?? process.env.DATABASE_URL
  if (!sourceDatabaseUrl) {
    throw new Error('DATABASE_URL is required from --env-source or the current environment')
  }
  if (!options.database) {
    throw new Error('--database is required')
  }
  const environment = {
    ...process.env,
    ...source,
    DATABASE_URL: buildDatabaseUrl(sourceDatabaseUrl, options.database),
    NODE_ENV: 'test',
    APP_ORIGIN: options.appOrigin ?? 'http://127.0.0.1:5174',
    PORT: options.port ?? '3002',
    LATITUDE_API_PROXY_TARGET: options.apiProxyTarget ?? 'http://127.0.0.1:3002',
    IP_HASH_SECRET: 'latitude-test-secret-that-is-at-least-32-chars',
  }
  delete environment.OPENROUTER_API_KEY
  delete environment.OPENROUTER_MODEL
  delete environment.OPENROUTER_FALLBACK_MODELS
  environment.TEST_DATABASE_URL = environment.DATABASE_URL
  environment.LATITUDE_TEST_DATABASE_URL = environment.DATABASE_URL
  return environment
}

function commandForPlatform(command: string) {
  if (process.platform !== 'win32') return command
  if (command === 'npm' || command === 'npx') return `${command}.cmd`
  return command
}

function quoteWindowsArg(value: string) {
  if (!/[ ()&^%!"<>|]/.test(value)) return value
  return `"${value.replaceAll('"', '\\"')}"`
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const environment = buildEnvironment(options)
  if (!options.command.length) {
    const dbName = new URL(environment.DATABASE_URL).pathname.slice(1)
    process.stdout.write(JSON.stringify({
      database: dbName,
      nodeEnv: environment.NODE_ENV,
      appOrigin: environment.APP_ORIGIN,
      port: environment.PORT,
      apiProxyTarget: environment.LATITUDE_API_PROXY_TARGET,
      openRouterDisabled: true,
    }, null, 2))
    process.stdout.write('\n')
    return
  }
  const [command, ...args] = options.command
  const executable = process.platform === 'win32'
    ? (process.env.ComSpec ?? 'cmd.exe')
    : commandForPlatform(command)
  const childArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', [commandForPlatform(command), ...args].map(quoteWindowsArg).join(' ')]
    : args
  const child = spawn(executable, childArgs, {
    env: environment,
    stdio: 'inherit',
  })
  const exitCode = await new Promise<number | null>((resolve) => {
    child.on('exit', resolve)
  })
  process.exit(exitCode ?? 1)
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
