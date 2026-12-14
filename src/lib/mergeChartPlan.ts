import type { ChartPlan } from '../../server/lib/chart-contract'
type Fields = Record<string, unknown>
const fields = (value: unknown): Fields => value && typeof value === 'object' ? value as Fields : {}

/** Compare the leaves of the plan so edits to two different cases survive a rebase.
 * An observation and its source are one claim. Never combine them across versions. */
export function mergeChartPlan(base:ChartPlan, local:ChartPlan, latest:ChartPlan) {
  const conflicts:string[]=[]
  function merge(a:unknown,b:unknown,c:unknown,path:string[]):unknown {
    const equal = (left:unknown,right:unknown) => JSON.stringify(left) === JSON.stringify(right)
    if (equal(a,b)) return c
    if (equal(a,c) || equal(b,c)) return b
    const group=path[0]
    const atomic = path.length===2 && (group==='realised' || group==='composition')
    if (!atomic && (typeof b==='object'||typeof c==='object')) {
      const previous=fields(a), mine=fields(b), remote=fields(c)
      const keys=new Set([...Object.keys(previous),...Object.keys(mine),...Object.keys(remote)])
      return Object.fromEntries([...keys].map(key=>[key,merge(previous[key],mine[key],remote[key],[...path,key])])
        .filter(([,value])=>value!==undefined))
    }
    conflicts.push(path.join(' / '))
    return b
  }
  return {value:merge(base,local,latest,[]) as ChartPlan,conflicts}
}
